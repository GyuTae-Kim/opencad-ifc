/**
 * 양중 검토의 표와 그림(127차, 순수 — DOM 없음): 크레인마다의 수, 드는 것마다의 무게와 반경과 정격과 남는 몫, 들지 못하는 까닭과 옮길 자리, 무게를 모르는 것, 층마다의 평면(크레인과 반경의 원과 기호), 모형에 얹을 선. 모으고 셈하는 것은 liftjobs.ts, 넣은 값은 liftbook.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells.
 *
 * - 번호: 드는 것은 P1(낮은 층부터, 이름의 차례로). 평면의 기호는 글로도 읽힌다: 동그라미는 드는 것, 세모는 쓸 몫을 넘은 것, 가위표는 못 드는 것, 마름모는 후크가 모자란 것, 네모는 무게를 모르는 것
 * - 반경은 무게 중심까지다. 평면의 기호도 무게 중심에 둔다
 * - 원은 크레인마다 가장 많이 쓴 정격 표의 줄마다이고, 그 반경까지 드는 무게를 적는다
 * - 바닥이 버티는지, 바람, 줄의 각, 어느 규정에 맞는지는 말하지 않는다
 * - 붐의 치수와 여유와 차례를 넣으면(128차) 도는 쪽과 반경과 가장 좁은 여유의 표, 옆에서 본 그림(크레인과 닿는 것마다 가장 못한 것 하나, 막히지 않은 것은 크레인마다 가장 빠듯한 것 하나 — liftview.ts)을 더한다. 놓을 수 있는 데를 넣으면 평면에 그 둘레와 찾은 자리의 크기를 그린다
 * - 여러 대로 나눈 것(129차)의 표와 평면과 CSV의 칸은 crewsheet.ts
 */
import type { LineSet3d } from 'opencad-viewer3d';
import type { ExpressId, ModelIndexData } from '../contracts';
import { shadowOf } from './areajobs';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { bodyLines, crewCells, crewHeads, crewNotes, crewPlan, crewTables, crewTotal, missText, pairTable } from './crewsheet';
import { fmtCount, fmtNum } from './format';
import type { JoineryFloor } from './joinery';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { type LiftUnit, METRIC, type RateChart, unitFor } from './liftbook';
import { plain } from './checkbook';
import type { LiftState, LiftTry, V3 } from './liftgauge';
import type { BlankWhy, LiftCrew, LiftPiece, LiftPlace, LiftResult, LiftsFound } from './liftjobs';
import type { Path } from './liftpath';
import type { Seated } from './liftplace';
import { pathLines, sideArt } from './liftview';
import { loopsIn, type Segs } from './planarea';
import { fileOf, type Paced, type PlanCut } from './plancut';
import { clipped, PlanTags } from './plantags';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { type Box, boxOf } from './shelf';
import { tableCells, type Table } from './thermsheet';

const LAYER = 'IfcTransportElement';
export const STATE_WORDS: Readonly<Record<LiftState | 'blind', string>> = { ok: '들 수 있음', tight: '쓸 몫을 넘음', hit: '길이 막힘', low: '후크가 모자람', no: '정격을 넘음', out: '반경이 표 밖', blind: '무게를 모름' };
const SIGNS: Readonly<Record<LiftState | 'blind', string>> = { ok: '○', tight: '△', hit: '▽', low: '◇', no: '×', out: '×', blind: '□' };
const BLANK_WORDS: Readonly<Record<BlankWhy, string>> = { shape: '형상이 없거나 닫히지 않음', stuff: '단위 무게를 모르는 재료', bare: '무게가 적히지 않은 설비나 가구' };
/** 들지 못하는 것 */
export const fails = (s: LiftResult['state']): boolean => s === 'no' || s === 'out' || s === 'low' || s === 'hit';
const WAY_WORDS: Readonly<Record<string, string>> = { '1': '시계 반대 방향', '-1': '시계 방향', '0': '내려놓는 데만' };
export const SWING_LACKS: Readonly<Record<LiftsFound['swingLacks'][number], string>> = { booms: '붐의 치수', room: '붐에서 둘 여유', order: '서는 차례' };
const SEAT_WORDS: Readonly<Record<NonNullable<Seated['why']>, string>> = { out: '놓을 데의 밖', house: '건물에 걸림', yard: '쌓아 두는 곳에 걸림', crane: '다른 크레인과 겹침' };
type State = LiftResult['state'];
type P2 = readonly [number, number];

export class LiftBoard {
  readonly counts: Readonly<Record<State, number>>;
  readonly unit: LiftUnit;
  /** 장면 좌표에 더하면 파일의 좌표(m)가 되는 것 */
  shift: readonly [number, number, number] = [0, 0, 0];
  private readonly shades = new Map<ExpressId, Segs>();
  constructor(readonly found: LiftsFound, private readonly length: ModelIndexData['lengthUnit']) {
    this.unit = unitFor(length.toMetre);
    const counts: Record<State, number> = { ok: 0, tight: 0, hit: 0, low: 0, no: 0, out: 0, blind: 0 };
    for (const r of found.results) counts[r.state]++;
    this.counts = counts;
  }
  /** 길이는 cm까지, 무게는 kg까지. 좌표는 여섯 자리가 넘으므로 유효 숫자로 줄이지 않는다 */
  long(v: number | undefined): string {
    return v === undefined ? '' : String(Number((v / this.unit.m).toFixed(2)));
  }
  heavy(kg: number | undefined): string {
    return kg === undefined ? '' : String(Number((kg / this.unit.kg).toFixed(this.unit === METRIC ? 3 : 0)));
  }
  name(p: LiftPiece): string {
    return p.name || p.type || p.cls;
  }
  private who(id: ExpressId): string {
    const { site } = this.found;
    return site.nameOf(id) || site.classOf(id);
  }
  /** 매다는 것까지의 무게 */
  load(p: LiftPiece): number {
    return (p.kg ?? p.least) + this.found.set.hook! + this.found.set.gear!;
  }
  /** 쓸 수 있는 무게에서 남는 것(넘으면 음수) */
  private left({ piece, best }: LiftResult): number | undefined {
    return best?.rated === undefined || (piece.kg === undefined && best.state !== 'no') ? undefined : best.rated * this.found.set.use! - this.load(piece);
  }
  state(s: State): string {
    return `${SIGNS[s]} ${uiText(STATE_WORDS[s])}`;
  }
  /** 못 드는 까닭을 한 줄로 */
  why({ piece, state, best }: LiftResult): string {
    const u = uiText;
    const { heavy, long } = this.unit;
    if (state === 'blind') return this.blank(piece);
    if (!best) return '';
    if (best.out) return `${u(best.out.at === 'put' ? '내려놓는 데의 반경' : '들어 올리는 데의 반경')} ${this.long(best.out.r)} ${long} · ${u(best.out.why === 'near' ? '가장 짧은 반경보다 가까움' : '표의 마지막 줄보다 멂')}`;
    if (state === 'hit') return this.stuck(best);
    if (state === 'no') return `${u('정격을 넘은 무게')} ${this.heavy(this.load(piece) - best.rated!)} ${heavy}${piece.kg === undefined ? ` (${u('적어도')})` : ''}`;
    if (state === 'low') return `${u('모자란 후크의 높이')} ${this.long(best.need! - best.have!)} ${long}`;
    return state === 'tight' ? `${u('쓸 몫을 넘은 무게')} ${this.heavy(this.load(piece) - best.rated! * this.found.set.use!)} ${heavy}` : '';
  }
  /** 길이 막힌 까닭 */
  stuck(t: LiftTry): string {
    const u = uiText;
    const { look } = t;
    // 길이 아니라 무게나 반경이나 높이가 모자란 것
    if (t.state !== 'hit') return uiText(STATE_WORDS[t.state]);
    if (look?.block) return `${u(look.block.why === 'above' ? '놓을 자리의 위에 이미 선 것' : '들어 올리는 데에 이미 선 것')}: ${this.who(look.block.who)}`;
    return look ? this.barred(look.path) : '';
  }
  private barred(p: Path): string {
    const u = uiText;
    const { long } = this.unit;
    const who = (id: ExpressId | undefined): string => (id === undefined ? '' : `: ${this.who(id)}`);
    if (p.why === 'boom') return p.clear <= 0 ? `${u('붐이 닿는 것')}${who(p.who)}` : `${u('붐에서 여유가 모자란 것')}${who(p.who)} · ${this.long(p.clear)} ${long}`;
    if (p.why === 'high') return `${u('넘어갈 높이가 모자람')}${who(p.over)} · ${u('후크가 올라갈 높이')} ${this.long(p.need)} ${long} > ${this.long(p.have)} ${long}`;
    return p.why ? u(p.why === 'self' ? '매단 부재가 제 붐에 닿음' : p.why === 'reach' ? '넣은 붐의 길이로는 되지 않는 반경' : '도는 동안의 반경에서 정격이 모자람') : '';
  }
  /** 놓인 데가 걸리는지 */
  seat(s: Seated | undefined): string {
    const u = uiText;
    return !s ? '' : s.why ? `${u(SEAT_WORDS[s.why])}${s.crane ? `: ${s.crane}` : s.who === undefined ? '' : `: ${this.who(s.who)}`}` : u('걸리지 않음');
  }
  /** 찾은 자리를 한 줄로 */
  placed(p: LiftPlace): string {
    const u = uiText;
    const { best } = p;
    if (!best) return `${p.crane}: ${u('놓을 수 있는 데에 걸리지 않고 놓을 자리가 없습니다.')}`;
    const at = `${best.zone.name} (${this.long(best.at[0] + this.shift[0])}, ${this.long(best.at[1] + this.shift[1])})`;
    const unseen = [...(this.found.set.bodies?.some((b) => plain(b.name) === plain(p.crane)) ? [] : [u('차지하는 크기는 보지 않음')]), ...(p.looked ? [] : [u('붐의 길은 보지 않음')])];
    return `${p.crane} → ${at}${unseen.length ? ` (${unseen.join(' · ')})` : ''}: ${best.all ? u(`들 것 ${fmtCount(p.total)}개를 모두 들 수 있는 자리입니다.`) : u(`모두 드는 자리는 찾지 못했습니다. 가장 많이 드는 데에서 ${fmtCount(p.total)}개 가운데 ${fmtCount(best.lifted)}개입니다.`)}`;
  }
  /** 무게를 모르는 것들 */
  private blank(p: LiftPiece): string {
    const by = new Map<string, string[]>();
    for (const b of p.blank) ((k, v) => ((l) => v && !l.includes(v) && l.push(v))(by.get(k) ?? by.set(k, []).get(k)!))(uiText(BLANK_WORDS[b.why]), b.why === 'stuff' ? b.stuff || uiText('재료 모름') : this.who(b.id));
    return [...by].map(([k, l]) => `${k}: ${l.slice(0, 3).join(', ')}${l.length > 3 ? ` +${fmtCount(l.length - 3)}` : ''}`).join(' · ');
  }
  /** 되는 크레인들. 가장 나은 것이 앞 */
  private others({ tries, best, piece }: LiftResult): string {
    return piece.kg === undefined ? '' : tries.filter((t) => t !== best && t.state === 'ok').map((t) => t.crane).join(', ');
  }
  /** 넣은 자리로 옮기면 되는 것 */
  moved({ moves }: LiftResult): string {
    return moves.slice(0, 3).map((m) => `${m.crane} → ${m.to}`).join(' · ') + (moves.length > 3 ? ` +${fmtCount(moves.length - 3)}` : '');
  }
  private note(r: LiftResult): string {
    const u = uiText;
    const { piece: p } = r;
    return [
      ...(p.count > 1 ? [u(`${fmtCount(p.count)}개를 한 덩어리로`)] : []),
      ...(p.given === undefined ? [] : [u('넣은 무게')]),
      ...(p.even ? [u('무게 중심은 형상의 한가운데로 봄')] : []),
      ...(p.slack > 0.005 ? [`${u('무게 중심이 어긋날 수 있는 만큼 더함')} ${this.long(p.slack)} ${this.unit.long}`] : []),
      ...(r.best?.look?.path.turn ? [u('긴 쪽이 붐을 향하면 닿으므로 돌려 잡을 것')] : []),
      ...(this.found.desk && r.best && !r.best.look && (r.state === 'ok' || r.state === 'tight') ? [u('붐의 길은 보지 않음')] : []),
      ...(this.found.desk?.hold(p).joined.length ? [u('겹쳐 그렸거나 맞물린 것과는 견주지 않음')] : []),
      ...(r.best?.yard && this.found.yards.length > 1 ? [`${u('들어 올리는 데')}: ${r.best.yard}`] : []),
      ...((t) => (t ? [`${u('이것도 됨')}: ${t}`] : []))(this.others(r)),
    ].join(' · ');
  }
  place({ piece: p }: Pick<LiftResult, 'piece'>): string {
    return [p.floor?.name ?? '', p.no, this.name(p)].filter(Boolean).join(' · ');
  }
  /** 나누었을 때 어느 크레인이 드는지. 들 크레인이 없으면 그 까닭(129차) */
  shared(p: LiftPiece): string {
    const { crew } = this.found;
    const miss = crew?.missed.find((m) => m.piece === p);
    const mate = crew?.mates.find((m) => m.own.some((o) => o.piece === p));
    return miss ? `${uiText('나누어도 들 크레인이 없음')}: ${missText(miss, this)}` : mate ? `${uiText('나누면 드는 크레인')}: ${mate.name}` : '';
  }
  /** 한 줄로: 무게와 크레인과 까닭 */
  told(r: LiftResult): string {
    const { heavy, long } = this.unit;
    return [`${uiText('무게')} ${this.heavy(r.piece.kg ?? r.piece.least)} ${heavy}${r.piece.kg === undefined ? ` (${uiText('적어도')})` : ''}`, ...(r.best ? [`${r.best.crane} ${r.best.chart}`, `${uiText('반경')} ${this.long(Math.max(r.best.put, r.best.pick ?? 0))} ${long}`, ...(r.best.rated === undefined ? [] : [`${uiText('정격')} ${this.heavy(r.best.rated)} ${heavy}`])] : []), this.why(r), ...((m) => (m ? [`${uiText('옮기면 되는 자리')}: ${m}`] : []))(this.moved(r)), this.shared(r.piece)].filter(Boolean).join(' · ');
  }

  /** 놓을 자리에서 겹쳐 그렸거나 맞물린 것이 있어 그것과는 견주지 않은 것의 수 */
  get joined(): number {
    const { desk, results } = this.found;
    return desk ? results.filter((r) => r.best?.look && desk.hold(r.piece).joined.length).length : 0;
  }
  notes(): string[] {
    const u = uiText;
    const { found: { set, site, twins, idle, lostTasks, bare, cranes, results, desk, swingLacks, lostYards, idleStores, lostHands, idleHands, places, crew }, unit, counts } = this;
    const n = fmtCount;
    const loose = desk ? results.filter((r) => desk.loose(r.piece)).length : 0;
    const blind = desk ? this.used().filter((c) => !desk.booms.has(plain(c.name))) : [];
    const lost = cranes.flatMap((c) => c.lost);
    return [
      u('반경은 크레인의 도는 가운데에서 무게 중심까지의 수평 거리입니다. 정격 표의 두 줄 사이는 더 먼 줄의 값으로 보고, 표 밖은 들 수 없는 것으로 보았습니다.'),
      u(set.noYard ? '들어 올리는 데의 반경은 보지 않고 내려놓는 데만 보았습니다.' : '들어 올리는 데와 내려놓는 데를 같은 표로 보고 작은 쪽의 정격과 견주었습니다.'),
      ...(!set.noYard && this.found.yards.length > 1 ? [u(set.stores?.length ? '쌓는 것을 나눠 넣은 부재는 그 야적장에서만, 나머지는 어느 한 곳에서 들 수 있으면 되는 것으로 보았습니다. 두 곳에 맞는 부재는 모든 곳에서 들 수 있어야 합니다.' : '쌓아 두는 곳이 여럿이면 그 가운데 어느 한 곳에서 들 수 있으면 되는 것으로 보았습니다.')] : []),
      ...(lostYards.length ? [`${u('쌓아 두는 곳에 없는 이름(그 부재는 모든 곳에서 들 수 있어야 되는 것으로 봄):')} ${lostYards.join(', ')}`] : []),
      ...(idleStores.length ? [`${u('맞는 부재가 없는 쌓는 것의 줄:')} ${idleStores.join(' · ')}`] : []),
      ...(lostHands.length ? [`${u('맡긴 크레인 가운데 정격 표가 있는 줄에 없는 이름(가장 넉넉한 크레인으로 봄):')} ${lostHands.join(', ')}`] : []),
      ...(idleHands.length ? [`${u('맞는 부재가 없는 맡길 것의 줄:')} ${idleHands.join(' · ')}`] : []),
      ...(set.yards?.some((y) => y.x1 !== undefined) && !set.noYard ? [u('네모로 넣은 쌓아 두는 곳은 가장 먼 귀에서 재었습니다.')] : []),
      `${u('견준 무게는 부재에 후크와 매다는 도구를 더한 것입니다:')} ${this.heavy(set.hook!)} + ${this.heavy(set.gear!)} ${unit.heavy}`,
      u('부재의 무게는 형상의 부피에 넣은 단위 무게를 곱한 것이고, 파일에 적힌 무게가 더 무거우면 그것입니다. 다른 부재와 겹쳐 그린 자리를 빼지 않았습니다.'),
      ...(set.sling === undefined || set.clear === undefined ? [u('매다는 길이나 비울 높이가 비어 후크의 높이는 셈하지 않았습니다.')] : results.some((r) => r.best && r.best.have === undefined) ? [u('정격 표에 후크의 높이가 없는 것은 올라가야 하는 높이만 적었습니다.')] : []),
      ...(counts.blind ? [u(`무게를 모르는 것 ${n(counts.blind)}개는 드는 것으로 세지 않았습니다.`)] : []),
      ...((l) => (l.length ? [`${u('멀어질수록 무게가 커지는 줄이 있어 작은 쪽으로 본 표:')} ${l.map((c) => c.name).join(', ')}`] : []))(this.used().filter((c) => c.rows.some((x, i) => i && x.kg > c.rows[i - 1]!.kg))),
      ...(twins ? [u(`같은 자리에 두 번 적혀 한 번만 센 것 ${n(twins)}개`)] : []),
      ...(bare ? [u(`형상이 없어 표에 없는 부재 ${n(bare)}개`)] : []),
      ...(lost.length ? [`${u('정격 표에 없는 이름:')} ${[...new Set(lost)].join(', ')}`] : []),
      ...(idle.length ? [`${u('쓰이지 않은 무게의 줄:')} ${idle.map((r) => r.what).join(' · ')}`] : []),
      ...(lostTasks.length ? [`${u('맞는 일이 없는 말:')} ${lostTasks.join(', ')}`] : []),
      ...(site.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.mute.join(' · ')}`] : []),
      ...(!desk ? [`${u('붐이 이미 선 것에 닿는지는 보지 않았습니다. 비어 있는 것:')} ${swingLacks.map((l) => u(SWING_LACKS[l])).join(', ')}`] : [
        u(set.noYard ? '들어 올리는 데를 보지 않으므로 도는 길은 보지 않고 내려놓는 데의 붐만 보았습니다.' : '붐은 들어 올린 반경, 내려놓을 반경, 정격 표의 줄마다의 반경에서 두 쪽으로 돌려 보았습니다. 돌면서 함께 눕히거나 세우는 것은 보지 않았습니다.'),
        `${u('붐의 겉에서 이미 선 것까지 둘 여유')}: ${this.long(set.room)} ${unit.long}`,
        u('이미 선 것은 모형에 있는 것뿐입니다. 비계, 가설물, 전선, 이웃 건물, 대지의 땅은 보지 않았습니다. 같은 차례이거나 기간이 겹치는 것은 이미 선 것으로 보았습니다.'),
        u('내려놓는 동안 옆의 것과의 사이는 보지 않았습니다. 크레인이 놓인 높이보다 낮은 것은 바닥으로 보아 붐과 견주지 않았습니다.'),
        ...(set.sling === undefined ? [u('매다는 길이가 비어 매단 부재가 넘어갈 높이와 붐에 닿는지는 보지 않았습니다.')] : []),
        ...(desk.stages.loose ? [u(`차례에 들지 않아 처음부터 선 것으로 본 부재 ${n(desk.stages.loose)}개`)] : []),
        ...(loose ? [u(`차례를 몰라 나머지가 모두 선 것으로 본 들 것 ${n(loose)}개`)] : []),
        ...(this.joined ? [u(`놓을 자리에서 겹쳐 그렸거나 맞물린 것이 있어 그것과는 견주지 않은 부재가 ${n(this.joined)}개 있습니다.`)] : []),
        ...(desk.stages.idle.length ? [`${u('맞는 부재가 없는 차례의 줄:')} ${desk.stages.idle.join(' · ')}`] : []),
        ...(blind.length ? [`${u('붐의 치수를 넣지 않아 길을 보지 않은 표:')} ${blind.map((c) => c.name).join(', ')}`] : []),
      ]),
      ...((l) => (l.length && (set.bodies || set.zones || desk) ? [`${u('차지하는 크기를 넣지 않아 걸리는지 보지 않은 크레인:')} ${l.join(', ')}`] : []))(cranes.filter((c) => c.post.charts.length && !set.bodies?.some((b) => plain(b.name) === plain(c.row.name))).map((c) => c.row.name)),
      ...((l) => (l.length ? [`${u('뒤로 도는 반지름을 넣지 않아 몸이 도는 데를 보지 않은 크레인:')} ${l.join(', ')}`] : []))((set.bodies ?? []).filter((b) => b.tail === undefined).map((b) => b.name)),
      ...crewNotes(this.found, this),
      ...(places ? [`${u('놓을 자리는 넣은 데를 나눠 보며 찾은 것입니다. 찾지 못했다고 없는 것은 아닙니다. 나눈 칸:')} ${this.long(places.reduce((m, p) => Math.max(m, p.step), 0))} ${unit.long}`] : []),
      ...(places || crew ? [u('놓을 자리의 크기는 다 지은 건물과 쌓아 두는 곳에 걸리지 않게 보았습니다. 바닥이 버티는지와 들어오고 나갈 길은 보지 않았습니다.')] : []),
      u('바닥이 크레인을 버티는지, 바람, 줄의 각, 붐과 부재의 휨과 흔들림, 어느 규정에 맞는지는 보지 않았습니다.'),
    ];
  }
  /** 두 판을 견줄 때: 층과 이름마다 */
  totals(): { key: string; name: string; text: string }[] {
    const by = new Map<string, LiftResult[]>();
    for (const r of this.found.results) ((k) => (by.get(k) ?? by.set(k, []).get(k)!).push(r))([r.piece.floor?.name ?? '', this.name(r.piece)].filter(Boolean).join(' · '));
    const places = (this.found.places ?? []).map((p) => ((name) => ({ key: `place ${p.crane}`, name, text: p.best ? `${p.best.zone.name} ${fmtCount(p.best.lifted)} / ${fmtCount(p.total)}` : uiText('놓을 수 있는 자리가 없음') }))(`${uiText('놓을 자리')} · ${p.crane}`));
    const { crew } = this.found;
    return [...[...by].map(([name, l]) => ({ key: name, name, text: l.map((r) => `${this.heavy(r.piece.kg ?? r.piece.least)} ${this.unit.heavy} ${uiText(STATE_WORDS[r.state])}${r.best ? ` (${r.best.crane})` : ''}`).sort().join(', ') })), ...places, ...(crew ? [crewTotal(crew)] : [])];
  }

  tables(): Table[] {
    const u = uiText;
    const { found: { set, results, cranes, dense, desk, places, seats }, unit } = this;
    const [m, t] = [` (${unit.long})`, ` (${unit.heavy})`];
    const count = (n: number): string => u(`모두 ${fmtCount(n)}개`);
    const bad = results.filter((r) => r.state !== 'ok');
    const told = results.filter(({ piece: p }) => p.told !== undefined || p.given !== undefined);
    const many = (crane: string, s: LiftState): string => ((k) => (k ? fmtCount(k) : ''))(results.filter((r) => r.piece.kg !== undefined && r.tries.some((x) => x.crane === crane && x.state === s)).length);
    const most = (l: readonly number[]): number | undefined => (l.length ? l.reduce((a, b) => Math.max(a, b)) : undefined);
    return [
      {
        mark: u('크레인마다'), count: u(`들 것 ${fmtCount(results.length)}개`),
        heads: [u('크레인'), 'X' + m, 'Y' + m, u('놓인 높이') + m, u('정격 표'), ...(['ok', 'tight', 'hit', 'low', 'no', 'out'] as const).map((s) => u(STATE_WORDS[s])), u('들 수 있는 것 가운데 가장 무거운 것') + t, u('들 수 있는 것 가운데 가장 먼 반경') + m, u('맡은 것'), u('차지하는 크기')],
        rows: cranes.map(({ row, post }, i) => {
          const own = results.flatMap((r) => r.tries.flatMap((x) => (x.crane === row.name && x.state === 'ok' && r.piece.kg !== undefined ? [{ r, x }] : [])));
          return [row.name, this.long(row.x), this.long(row.y), this.long(row.z), post.charts.map((c) => c.name).join(', ') || u('옮겨 볼 자리'), ...(post.charts.length ? [fmtCount(own.length), many(row.name, 'tight'), many(row.name, 'hit'), many(row.name, 'low'), many(row.name, 'no'), many(row.name, 'out')] : ['', '', '', '', '', '']), this.heavy(most(own.map(({ r }) => this.load(r.piece)))), this.long(most(own.map(({ x }) => Math.max(x.put, x.pick ?? 0)))), post.charts.length ? fmtCount(results.filter((r) => r.state === 'ok' && r.best?.crane === row.name).length) : '', seats[i] && !seats[i].why && !set.bodies?.some((b) => plain(b.name) === plain(row.name)) ? u('차지하는 크기는 보지 않음') : this.seat(seats[i])];
        }),
      },
      ...pairTable(this.found.pairs ?? [], u('함께 서 있는 크레인끼리'), this),
      ...crewTables(this.found, this),
      ...(places?.length ? [{
        mark: u('놓을 자리'), count: u(`크레인 ${fmtCount(places.length)}대`),
        heads: [u('크레인'), u('놓을 데'), 'X' + m, 'Y' + m, u('놓인 높이') + m, u('긴 쪽의 각 (°)'), u('들 수 있는 것'), u('표의 반경까지 가장 적게 남는 것') + m, u('들지 못하는 것')],
        rows: places.map((p) => ((b) => (b ? [p.crane, b.zone.name, this.long(b.at[0] + this.shift[0]), this.long(b.at[1] + this.shift[1]), this.long(b.zone.z + this.shift[2]), b.angle === undefined ? '' : fmtNum(Number(((b.angle * 180) / Math.PI).toFixed(1))), `${fmtCount(b.lifted)} / ${fmtCount(p.total)}${p.blind ? ` (${u(STATE_WORDS.blind)} ${fmtCount(p.blind)})` : ''}`, b.all ? this.long(b.spare) : '', p.missed.slice(0, 8).map((x) => x.no).join(', ') + (p.missed.length > 8 ? ` +${fmtCount(p.missed.length - 8)}` : '')] : [p.crane, u('놓을 수 있는 자리가 없음'), '', '', '', '', '', '', '']))(p.best)),
      }] : []),
      ...(bad.length ? [{
        mark: u('들지 못하거나 빠듯한 것'), count: count(bad.length),
        heads: [u('번호'), u('층'), u('이름'), u('답'), u('매다는 것까지') + t, u('가장 나은 크레인'), u('옮기면 되는 자리'), u('까닭')],
        rows: bad.map((r) => [r.piece.no, r.piece.floor?.name ?? '', this.name(r.piece), this.state(r.state), `${r.piece.kg === undefined ? `${u('적어도')} ` : ''}${this.heavy(this.load(r.piece))}`, r.best ? `${r.best.crane} · ${r.best.chart}` : '', this.moved(r), this.why(r)]),
      }] : []),
      {
        mark: u('드는 것마다'), count: count(results.length),
        heads: [u('번호'), u('층'), u('이름'), u('무게') + t, u('매다는 것까지') + t, u('답'), u('크레인'), u('정격 표'), u('들어 올리는 데의 반경') + m, u('내려놓는 데의 반경') + m, u('정격') + t, u('남는 몫') + t, u('쓴 몫 (%)'), u('후크가 올라갈 높이') + m, u('표의 후크 높이') + m, u('비고')],
        rows: results.map((r) => ((b: Partial<LiftTry>) => [r.piece.no, r.piece.floor?.name ?? '', this.name(r.piece), r.piece.kg === undefined ? u(STATE_WORDS.blind) : this.heavy(r.piece.kg), r.piece.kg === undefined ? '' : this.heavy(this.load(r.piece)), this.state(r.state), b.crane ?? '', b.chart ?? '', this.long(b.pick), this.long(b.put), this.heavy(b.rated), this.heavy(this.left(r)), b.share === undefined || r.piece.kg === undefined ? '' : fmtNum(Number((b.share * 100).toFixed(1))), this.long(b.need), this.long(b.have), this.note(r)])(r.best ?? {})),
      },
      ...((l) => (l.length ? [{
        mark: u('붐과 이미 선 것'), count: count(l.length),
        heads: [u('번호'), u('이름'), u('답'), u('크레인'), u('정격 표'), u('도는 쪽'), u('도는 반경') + m, u('붐의 가장 좁은 여유') + m, u('가장 가까운 것'), u('넘어갈 때 후크의 높이') + m, u('될 수 있는 높이') + m, u('넘어갈 것'), u('반대쪽'), u('까닭')],
        rows: l.map(({ r, b, look: { path: p, other } }) => [r.piece.no, this.name(r.piece), this.state(r.state), b.crane, b.chart, u(WAY_WORDS[p.way]!), this.long(p.at), Number.isFinite(p.clear) ? this.long(Math.max(0, p.clear)) : '', p.who === undefined ? '' : this.who(p.who), this.long(p.need), this.long(p.have), p.over === undefined ? '' : this.who(p.over), other ? (other.why ? `${SIGNS.hit} ${this.barred(other)}` : SIGNS.ok) : '', r.state === 'hit' ? this.why(r) : '']),
      }] : []))(desk ? results.flatMap((r) => (r.best?.look ? [{ r, b: r.best, look: r.best.look }] : [])) : []),
      ...(told.length ? [{
        mark: u('적힌 무게와 견줌'), count: count(told.length),
        heads: [u('번호'), u('이름'), u('형상에서 낸 무게') + t, u('파일에 적힌 무게') + t, u('넣은 무게') + t, u('쓴 무게') + t],
        rows: told.map(({ piece: p }) => [p.no, this.name(p), p.drawn === undefined ? u(STATE_WORDS.blind) : this.heavy(p.drawn), this.heavy(p.told), this.heavy(p.given), this.heavy(p.kg)]),
      }] : []),
      {
        mark: u('셈한 조건'), count: '', heads: [u('무엇'), u('값')],
        rows: [
          [u('들 것'), [set.what!, ...(set.floors ? [`${u('층')}: ${set.floors}`] : []), ...(set.task ? [`${u('공정표의 일')}: ${set.task}`] : []), ...(set.leave ? [`${u('빼는 말')}: ${set.leave}`] : [])].join(' · ')],
          [u('후크와 매다는 도구'), `${this.heavy(set.hook!)} + ${this.heavy(set.gear!)} ${unit.heavy}`], [u('정격에서 쓸 몫'), `${fmtNum(Number((set.use! * 100).toFixed(1)))} %`],
          [u('매다는 길이 · 비울 높이'), [set.sling, set.clear].map((v) => (v === undefined ? u('넣지 않음') : `${this.long(v)} ${unit.long}`)).join(' · ')], ...(set.over === undefined ? [] : [[u('넘어가야 할 높이'), `${this.long(set.over)} ${unit.long}`]]),
          ...(set.stores?.length && !set.noYard ? [[u('야적장마다 쌓는 것'), set.stores.map((r) => `${r.yard}: ${r.what}`).join(' · ')]] : []),
          ...(set.hands?.length ? [[u('크레인마다 맡길 것'), set.hands.map((r) => `${r.crane}: ${r.what}`).join(' · ')]] : []),
          ...(set.stand ? [[u('여러 대를 쓰는 법'), u(set.stand === 'turns' ? '차례로 씀' : '함께 서 있음')]] : []),
          ...(set.room === undefined ? [] : [[u('붐과 매단 부재에서 둘 여유'), `${this.long(set.room)} ${unit.long}`]]),
          ...(set.order?.length ? [[u('서는 차례'), set.order.map((r, i) => `${i + 1}. ${r.floor}${r.what === '*' ? '' : ` ${r.what}`}`).join(' · ')]] : set.byPlan ? [[u('서는 차례'), u('공정표의 날짜')]] : []),
          ...(set.booms ?? []).map((b) => [`${u('붐')}: ${b.name}`, `${u('길이')} ${this.long(b.long)} · ${u('밑 점의 높이')} ${this.long(b.foot)} · ${u('앞으로 나간 거리')} ${this.long(b.ahead)} · ${u('두께')} ${this.long(b.thick)} ${unit.long}${b.flat ? ` · ${u('수평')}` : ''}`]),
          ...(set.bodies ?? []).map((b) => [`${u('차지하는 크기')}: ${b.name}`, `${this.long(b.long)} × ${this.long(b.wide)} ${unit.long}${b.tail === undefined ? '' : ` · ${u('뒤로 도는 반지름')} ${this.long(b.tail)}`}${b.top === undefined ? '' : ` · ${u('꼭대기 높이')} ${this.long(b.top)}`}`]),
          ...[...dense].map(([stuff, d]) => [`${u('단위 무게')}: ${stuff || u('재료 모름')}`, `${fmtNum(Number((d.kg / unit.kgm3).toFixed(1)))} ${unit.dense}${d.file ? ` (${u('파일에 적힘')})` : ''}`]),
          ...this.used().map((c) => [`${u('정격 표')}: ${c.name}`, [`${u('가장 짧은 반경')} ${this.long(c.near ?? c.rows[0]!.r)}`, ...c.rows.map((x) => `${this.long(x.r)} ${unit.long}: ${this.heavy(x.kg)} ${unit.heavy}${x.high === undefined ? '' : ` (${u('후크')} ${this.long(x.high)})`}`)].join(' · ')]),
        ],
      },
    ];
  }
  /** 크레인이 쓰는 표들 */
  private used(): RateChart[] {
    return [...new Set(this.found.cranes.flatMap((c) => c.post.charts))];
  }

  private get id(): ExpressId {
    return this.found.results[0]?.piece.id ?? 0;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id, found: { results } } = this;
    const [first, ...rest] = this.tables().map((x) => tableCells([x], { id, layer: LAYER }, pen, room));
    const floors = [...new Map(results.map((r) => [r.piece.floor?.key ?? '', r.piece.floor])).values()];
    const plans = floors.map((f) => ((own) => kindCell({ id, layer: LAYER, plate: (...at) => plaque(...at), heads: [], lines: [], rows: [], mark: `${f?.name ?? uiText('층 없음')} ${uiText('양중 평면')}`, count: uiText(`들 것 ${fmtCount(own.length)}개`), art: this.plan(f, own, pen) }, pen))(results.filter((r) => (r.piece.floor?.key ?? '') === (f?.key ?? ''))));
    const { crew } = this.found;
    const shares = !crew?.mates.length ? [] : floors.map((f) => ((own) => kindCell({ id, layer: LAYER, plate: (...at) => plaque(...at), heads: [], lines: [], rows: [], mark: `${f?.name ?? uiText('층 없음')} ${uiText('크레인 나누기')}`, count: uiText(`들 것 ${fmtCount(own.length)}개`), art: crewPlan({ id, layer: LAYER, crew, pieces: own.map((r) => ({ piece: r.piece, segs: this.outline(r) })), walls: this.walls(f, own), zones: this.grounds() }, pen) }, pen))(results.filter((r) => (r.piece.floor?.key ?? '') === (f?.key ?? ''))));
    const sides = this.sides().map(({ r, b, path }) => kindCell({
      id, layer: LAYER, plate: (...at) => plaque(...at), heads: [], lines: [], mark: `${r.piece.no} ${uiText('옆에서 본 붐')}`, count: `${b.crane} · ${b.chart}`, rows: [path.why ? this.barred(path) : `${uiText('붐의 가장 좁은 여유')} ${this.long(path.clear)} ${this.unit.long}`],
      art: sideArt({ id, layer: LAYER, desk: this.found.desk!, piece: r.piece, post: this.found.cranes.find((c) => c.row.name === b.crane)!.post, chart: b.chart, path, words: { who: path.who === undefined ? '' : this.who(path.who), gap: path.clear > 0 ? `${this.long(path.clear)} ${this.unit.long}` : uiText('닿음'), aside: uiText('(자른 면의 옆)'), radius: `${uiText('반경')} ${this.long(path.boom.r)} ${this.unit.long}`, piece: r.piece.no } }, pen),
    }, pen));
    return [...[...first!].map((c) => ({ ...c, alone: true as const })), ...plans, ...shares, ...sides, ...rest.flat().map((c) => ({ ...c, alone: true as const }))];
  }
  /** 옆에서 본 그림을 그릴 것: 막힌 것은 크레인과 표와 닿는 것마다 가장 못한 것, 나머지는 크레인마다 가장 빠듯한 것 */
  private sides(): { r: LiftResult; b: LiftTry; path: Path & { boom: { th: number; r: number } } }[] {
    const by = new Map<string, { r: LiftResult; b: LiftTry; path: Path & { boom: { th: number; r: number } } }>();
    for (const r of this.found.results) {
      const path = r.best?.look && !r.best.look.block ? r.best.look.path : undefined;
      if (!path?.boom || !(r.state === 'hit' || r.state === 'ok' || r.state === 'tight')) continue;
      const key = path.why ? [r.best!.crane, r.best!.chart, path.why, path.why === 'boom' ? path.who : path.over].join(' ') : r.best!.crane;
      const was = by.get(key);
      if (!was || (path.why === 'high' ? path.have! - path.need! < was.path.have! - was.path.need! : path.clear < was.path.clear)) by.set(key, { r, b: r.best!, path: { ...path, boom: path.boom } });
    }
    return [...by.values()].sort((a, b) => Number(!a.path.why) - Number(!b.path.why));
  }
  private shade(id: ExpressId): Segs {
    const el = (): Segs => ((e) => (e ? shadowOf(e) : []))(this.byId().get(id));
    return this.shades.get(id) ?? this.shades.set(id, el()).get(id)!;
  }
  private index: Map<ExpressId, LiftsFound['site']['elements'][number]> | null = null;
  private byId(): Map<ExpressId, LiftsFound['site']['elements'][number]> {
    return (this.index ??= new Map(this.found.site.elements.map((e) => [e.id, e])));
  }
  private units: Map<ExpressId, ExpressId[]> | null = null;
  /** 들 것 하나를 위에서 본 윤곽 */
  private outline(r: LiftResult): Segs {
    const { site, set } = this.found;
    return ((this.units ??= new Map((set.apart ? site.units.apart : site.units.whole).map((x) => [x.id, x.leaves]))).get(r.piece.id) ?? []).flatMap((x) => this.shade(x));
  }
  /** 그 층의 벽들(들 것은 뺀다) */
  private walls(floor: JoineryFloor | null, own: readonly LiftResult[]): Segs[] {
    const { site } = this.found;
    return site.elements.filter((e) => /^IfcWall/.test(e.layer) && !!floor && !own.some((r) => r.piece.id === e.id) && site.floorOf(e.id)?.key === floor.key).map((e) => this.shade(e.id)).filter((s) => s.length);
  }
  private grounds(): { name: string; ring: P2[] }[] {
    return (this.found.set.zones ?? []).map((v) => ({ name: v.name, ring: v.ring.map(([x, y]): P2 => [x - this.shift[0], y - this.shift[1]]) }));
  }
  /** 한 층의 평면. 들 것에서 멀리 떨어진 크레인과 쌓아 두는 곳은 그리지 않는다: 자리를 잘못 넣은 것이면 종이가 커진다 */
  private plan(floor: JoineryFloor | null, own: readonly LiftResult[], pen: Lettering): KindCell['art'] {
    const { id, found: { cranes, yards, set }, unit } = this;
    const t = DIM * pen.size;
    const outlines = own.map((r) => ({ r, segs: this.outline(r) }));
    const core = boxOf([...outlines.flatMap(({ segs }) => segs), ...own.flatMap((r) => [r.piece.cg[0], r.piece.cg[1]])]);
    const size = Math.max(core[2] - core[0], core[3] - core[1]);
    const reach = (c: LiftsFound['cranes'][number]): number => c.post.charts.reduce((m, x) => Math.max(m, x.rows.at(-1)!.r), 0);
    const nearBy = ([x, y]: P2, far: number): boolean => Math.hypot(Math.max(core[0] - x, x - core[2], 0), Math.max(core[1] - y, y - core[3], 0)) <= far;
    const posts = cranes.filter((c) => nearBy(c.post.at, reach(c) + size + 20));
    const stacks = yards.filter((y) => !set.noYard && nearBy([y.box[0], y.box[1]], 2 * size + 200));
    const grounds = this.grounds().filter((v) => v.ring.some(([x, y]) => nearBy([x, y], size + 60)));
    const bodyOf = (crane: string) => set.bodies?.find((b) => plain(b.name) === plain(crane));
    const seated = [...posts.flatMap((c) => ((s) => (s && !s.why ? [{ at: c.post.at, angle: s.angle, body: bodyOf(c.row.name), name: '' }] : []))(this.found.seats[cranes.indexOf(c)])), ...(this.found.places ?? []).flatMap((p) => (p.best ? [{ at: p.best.at, angle: p.best.angle, body: bodyOf(p.crane), name: `${p.crane} ${uiText('찾은 자리')}` }] : []))];
    const [x0, y0, x1, y1] = boxOf([...core, ...posts.flatMap((c) => [...c.post.at]), ...stacks.flatMap((y) => [...y.box]), ...grounds.flatMap((v) => v.ring.flat()), ...seated.flatMap((v) => [v.at[0] - (v.body?.long ?? 0) / 2, v.at[1] - (v.body?.long ?? 0) / 2, v.at[0] + (v.body?.long ?? 0) / 2, v.at[1] + (v.body?.long ?? 0) / 2])]);
    const pad = 6 * t;
    const walls = this.walls(floor, own);
    const used = [...new Set(own.map((r) => r.state))];
    const legend = (['ok', 'tight', 'hit', 'low', 'no', 'out', 'blind'] as const).filter((s) => used.includes(s)).map((s) => ({ s, text: uiText(STATE_WORDS[s]) }));
    const barred = own.flatMap((r) => ((p) => (r.state === 'hit' && p?.why === 'boom' && p.boom ? [{ r, p, ends: this.found.desk!.ends(cranes.find((c) => c.row.name === r.best!.crane)!.post, r.best!.chart, p.boom)! }] : []))(r.best?.look?.block ? undefined : r.best?.look?.path));
    const signs: { s: State | 'crane' | 'ring' | 'zone' | 'boom'; text: string }[] = [...legend, ...(posts.length ? [{ s: 'crane' as const, text: uiText('크레인의 도는 가운데') }, { s: 'ring' as const, text: uiText('정격 표의 반경과 거기까지 드는 무게') }] : []), ...(grounds.length || seated.length ? [{ s: 'zone' as const, text: uiText('놓을 수 있는 데와 크레인이 차지하는 크기') }] : []), ...(barred.length ? [{ s: 'boom' as const, text: uiText('붐과 그것이 닿거나 여유가 모자란 데') }] : [])];
    return {
      wide: Math.max(x1 - x0 + 2 * pad, (3.4 + signs.reduce((m, { text }) => Math.max(m, pen.wide(text)), 0)) * t), high: y1 - y0 + 2 * pad, below: (1.7 * signs.length + 0.4) * t, over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
        type Sign = NonNullable<PlanCut['signs']>[number];
        const frame: Box = [x0 + dx - pad, y0 + dy - pad, x1 + dx + pad, y1 + dy + pad];
        const under = (l: readonly Segs[], layer: string): Sign => ({ id, layer, lines: l.flatMap((s) => loopsIn(s).flatMap((p) => clipped(p, dx, dy, frame))), texts: [] });
        const thin: Sign = { id, layer: LAYER, lines: [], texts: [] };
        const bold: Sign = { id, layer: LAYER, lines: [], texts: [], bold: true };
        const tags = new PlanTags(thin, frame, pen, t);
        const circle = ([cx, cy]: P2, r: number, n: number, from = 0): number[] => Array.from({ length: n }, (_, k) => [cx + r * Math.cos(from + (k * 2 * Math.PI) / n), cy + r * Math.sin(from + (k * 2 * Math.PI) / n)]).flat();
        const mark = (s: State, [cx, cy]: P2): void => {
          const r = 0.45 * t;
          if (s === 'no' || s === 'out') for (const k of [1, -1]) bold.lines.push({ points: [cx - r, cy - r * k, cx + r, cy + r * k], closed: false });
          else (s === 'ok' ? thin : bold).lines.push({ points: s === 'ok' ? circle([cx, cy], r, 16) : s === 'tight' || s === 'hit' ? circle([cx, cy], 1.2 * r, 3, s === 'hit' ? 0 - Math.PI / 2 : Math.PI / 2) : circle([cx, cy], 1.2 * r, 4, s === 'low' ? 0 : Math.PI / 4), closed: true });
        };
        for (const { r } of outlines) ((at: P2) => (mark(r.state, at), tags.block([at[0] - 0.6 * t, at[1] - 0.6 * t, at[0] + 0.6 * t, at[1] + 0.6 * t])))([r.piece.cg[0] + dx, r.piece.cg[1] + dy]);
        for (const c of posts) ((x, y) => tags.block([x - t, y - t, x + t, y + t]))(c.post.at[0] + dx, c.post.at[1] + dy);
        // 못 드는 것의 번호부터
        for (const r of [...own].sort((a, b) => Number(a.state === 'ok') - Number(b.state === 'ok'))) {
          const at: P2 = [r.piece.cg[0] + dx, r.piece.cg[1] + dy];
          const w = (pen.wide(r.piece.no) * t) / 2 + 0.8 * t;
          tags.put(r.piece.no, at, [[w, 0], [0 - w, 0], [0, 1.4 * t], [0, -1.4 * t], [w, 1.4 * t], [0 - w, 1.4 * t], [w, -1.4 * t], [0 - w, -1.4 * t], [0, 2.8 * t], [0, -2.8 * t]].map(([p, q]): P2 => [at[0] + p!, at[1] + q!]), true);
        }
        for (const y of stacks) {
          const [a, b, c, d] = [y.box[0] + dx, y.box[1] + dy, y.box[2] + dx, y.box[3] + dy];
          if (c - a > t || d - b > t) thin.lines.push({ points: [a, b, c, b, c, d, a, d], closed: true });
          else thin.lines.push({ points: circle([(a + c) / 2, (b + d) / 2], 0.5 * t, 4, Math.PI / 4), closed: true });
          ((at) => tags.put(y.name, at, [[0, 0], [0, 1.6], [0, -1.6], [0, 3]].map(([p, q]): P2 => [at[0] + p! * t, at[1] + q! * t]), true))([(a + c) / 2, (b + d) / 2] as P2);
        }
        for (const v of grounds) {
          thin.lines.push({ points: v.ring.flatMap(([x, y]) => [x + dx, y + dy]), closed: true });
          ((at) => tags.put(v.name, at, [[0, 0], [0, 1.6], [0, -1.6], [0, 3.2], [0, -3.2]].map(([p, q]): P2 => [at[0] + p! * t, at[1] + q! * t]), true))(v.ring.reduce<P2>((m, p) => [m[0] + p[0] / v.ring.length, m[1] + p[1] / v.ring.length], [dx, dy]));
        }
        for (const v of seated) {
          const c: P2 = [v.at[0] + dx, v.at[1] + dy];
          if (v.body && v.angle !== undefined) {
            const [p, q, a, b] = [Math.cos(v.angle), Math.sin(v.angle), v.body.long / 2, v.body.wide / 2];
            (v.name ? bold : thin).lines.push({ points: [[a, b], [0 - a, b], [0 - a, 0 - b], [a, 0 - b]].flatMap(([m, n]) => [c[0] + m! * p - n! * q, c[1] + m! * q + n! * p]), closed: true });
          }
          if (v.body?.tail) thin.lines.push({ points: circle(c, v.body.tail, 48), closed: true });
          if (!v.name) continue;
          for (const [a, b] of [[1, 0], [0, 1]] as const) bold.lines.push({ points: [c[0] - a * t, c[1] - b * t, c[0] + a * t, c[1] + b * t], closed: false });
          tags.put(v.name, c, [[0, 2], [0, -2], [0, 3.4], [0, -3.4], [0, 5], [0, -5]].map(([p, q]): P2 => [c[0] + p! * t, c[1] + q! * t]), true);
        }
        for (const { p, ends: [a, b] } of barred) {
          for (const e of clipped([a[0], a[1], b[0], b[1]], dx, dy, frame).slice(0, 1)) bold.lines.push(e);
          if (p.spot) ((x, y) => void [1, -1].forEach((k) => bold.lines.push({ points: [x - 0.5 * t, y - 0.5 * k * t, x + 0.5 * t, y + 0.5 * k * t], closed: false })))(p.spot[0] + dx, p.spot[1] + dy);
        }
        // 크레인과 반경의 원. 원의 글은 빈 자리가 있을 때만: 표에 다 있다
        for (const c of posts) {
          const at: P2 = [c.post.at[0] + dx, c.post.at[1] + dy];
          const chart = this.favourite(c.row.name, own) ?? c.post.charts[0];
          thin.lines.push({ points: circle(at, 0.7 * t, 24), closed: true });
          for (const [a, b] of [[1, 0], [0, 1]] as const) thin.lines.push({ points: [at[0] - a * 1.1 * t, at[1] - b * 1.1 * t, at[0] + a * 1.1 * t, at[1] + b * 1.1 * t], closed: false });
          tags.put(c.row.name, at, [[0, 2], [0, -2], [0, 3.4], [0, -3.4]].map(([p, q]): P2 => [at[0] + p! * t, at[1] + q! * t]), true);
          for (const row of chart?.rows ?? []) {
            thin.lines.push(...clipped(circle(at, row.r, 96), 0, 0, frame));
            const text = `${this.long(row.r)} ${unit.long}: ${this.heavy(row.kg)} ${unit.heavy}`;
            const spot = Array.from({ length: 24 }, (_, k): P2 => ((w) => [at[0] + row.r * Math.cos(w), at[1] + row.r * Math.sin(w)])((k * Math.PI) / 12 + 0.2)).find((p) => tags.free(text, p));
            if (spot) tags.put(text, spot, [spot], false);
          }
        }
        signs.forEach(({ s, text }, i) => {
          const y = base - (1.1 + 1.7 * i) * t;
          const mid: P2 = [x + 1.1 * t, y];
          if (s === 'crane') thin.lines.push({ points: circle(mid, 0.5 * t, 16), closed: true }, { points: [mid[0] - 0.8 * t, y, mid[0] + 0.8 * t, y], closed: false }, { points: [mid[0], y - 0.8 * t, mid[0], y + 0.8 * t], closed: false });
          else if (s === 'ring') thin.lines.push({ points: Array.from({ length: 7 }, (_, k) => [x + 2.2 * t * (k / 6), y - 0.4 * t + 0.8 * t * Math.sin((k * Math.PI) / 6)]).flat(), closed: false });
          else if (s === 'zone') thin.lines.push({ points: [mid[0] - t, y - 0.5 * t, mid[0] + t, y - 0.5 * t, mid[0] + t, y + 0.5 * t, mid[0] - t, y + 0.5 * t], closed: true });
          else if (s === 'boom') bold.lines.push({ points: [mid[0] - t, y - 0.4 * t, mid[0] + t, y + 0.4 * t], closed: false }, { points: [mid[0] - 0.4 * t, y + 0.4 * t, mid[0] + 0.4 * t, y - 0.4 * t], closed: false });
          else mark(s, mid);
          thin.texts.push({ text, x: x + 3 * t + (pen.wide(text) * t) / 2, y, height: t, width: pen.wide(text) * t, left: true });
        });
        sheet.signs!.push(under(walls, 'IfcWall'), under(outlines.map((o) => o.segs).filter((s) => s.length), 'IfcBuildingElementProxy'), thin, bold);
      },
    };
  }
  /** 이 층에서 그 크레인이 가장 많이 쓴 표 */
  private favourite(crane: string, own: readonly LiftResult[]): RateChart | undefined {
    const by = new Map<string, number>();
    for (const r of own) for (const x of r.tries) if (x.crane === crane) by.set(x.chart, (by.get(x.chart) ?? 0) + 1);
    const [top] = [...by].sort((a, b) => b[1] - a[1]);
    return top && this.used().find((c) => c.name === top[0]);
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen, room), { id: this.id, layer: LAYER, notes: this.notes() }, this.length.toMetre > 0 ? this.length.toMetre : 1, pen, room);
  }
  /** CSV: 드는 것마다 한 줄. 좌표는 무게 중심이고 파일의 좌표다 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { unit, found: { set, crew } } = this;
    const [m, t] = [` (${unit.long})`, ` (${unit.heavy})`];
    const len = (v: number | undefined): number | null => (v === undefined ? null : Number((v / unit.m).toFixed(3)));
    const kg = (v: number | undefined): number | null => (v === undefined ? null : Number((v / unit.kg).toFixed(unit === METRIC ? 3 : 1)));
    const house = (f: JoineryFloor | null): [string, string] => [f?.house ?? '', !f ? '' : f.house && f.name.startsWith(`${f.house} · `) ? f.name.slice(f.house.length + 3) : f.name];
    return [
      [u('번호'), u('건물'), u('층'), u('이름'), u('형식'), u('종류'), u('품은 것의 수'), u('형상에서 낸 무게') + t, u('파일에 적힌 무게') + t, u('넣은 무게') + t, u('쓴 무게') + t, u('매다는 것까지') + t, u('답'), u('크레인'), u('정격 표'), u('들어 올리는 데'), u('들어 올리는 데의 반경') + m, u('내려놓는 데의 반경') + m, u('정격') + t, u('쓸 수 있는 무게') + t, u('남는 몫') + t, u('후크가 올라갈 높이') + m, u('표의 후크 높이') + m, u('되는 크레인'), u('옮기면 되는 자리'), u('까닭'), u('비고'), `X${m}`, `Y${m}`, `Z${m}`, u('밑의 높이') + m, u('부재의 높이') + m, u('도는 쪽'), u('도는 반경') + m, u('붐의 가장 좁은 여유') + m, u('가장 가까운 것'), u('넘어갈 때 후크의 높이') + m, u('될 수 있는 높이') + m, u('반대쪽'), ...(crew ? crewHeads(this) : [])],
      ...this.found.results.map((r): (string | number | null)[] => ((p, b: Partial<LiftTry>) => [p.no, ...house(p.floor), this.name(p), p.type, p.cls, p.count, kg(p.drawn), kg(p.told), kg(p.given), kg(p.kg), p.kg === undefined ? null : kg(this.load(p)), u(STATE_WORDS[r.state]), b.crane ?? '', b.chart ?? '', b.yard ?? '', len(b.pick), len(b.put), kg(b.rated), b.rated === undefined ? null : kg(b.rated * set.use!), kg(this.left(r)), len(b.need), len(b.have), r.piece.kg === undefined ? '' : r.tries.filter((x) => x.state === 'ok').map((x) => x.crane).join(', '), this.moved(r), this.why(r), this.note(r), ...[0, 1, 2].map((k) => len(p.cg[k]! + this.shift[k]!)), len(p.low + this.shift[2]), len(p.top - p.low), ...((l) => (l ? [u(WAY_WORDS[l.path.way]!), len(l.path.at), Number.isFinite(l.path.clear) ? len(Math.max(0, l.path.clear)) : null, l.path.who === undefined ? '' : this.who(l.path.who), len(l.path.need), len(l.path.have), l.other ? (l.other.why ? this.barred(l.other) : u('걸리지 않음')) : ''] : ['', null, null, '', null, null, '']))(b.look), ...(crew ? crewCells(crew, p, len, kg, this) : [])])(r.piece, r.best ?? {})),
    ];
  }

  /** 모형에서 볼 요소들 */
  near(results: readonly LiftResult[]): ExpressId[] {
    // 길이 막혔으면 닿는 것도 함께 보인다
    return [...new Set(results.flatMap((r) => [r.piece.id, ...(r.state === 'hit' && r.best?.look ? [r.best.look.block?.who ?? (r.best.look.path.why === 'high' ? r.best.look.path.over : r.best.look.path.who)] : [])]).flatMap((id) => (id === undefined ? [] : [id])))];
  }
  /** 크레인에서 부재까지. 붐의 길을 보았으면 붐과 도는 호와 가장 가까운 데(128차 — liftview.ts), 아니면 놓인 데에서 후크의 높이까지 올라가 무게 중심 위로 가서 내려온다 */
  wires(results: readonly Pick<LiftResult, 'piece' | 'best'>[]): Pick<LineSet3d, 'origin' | 'positions'> | null {
    const all: V3[] = [];
    const posts = new Map(this.found.cranes.map((c) => [c.row.name, c.post]));
    for (const { piece: p, best } of results) {
      const post = best && posts.get(best.crane);
      if (!post) continue;
      if (best.look && this.found.desk) {
        for (const v of pathLines(this.found.desk, p, post, best, this.found.yards.find((y) => y.name === best.yard))) all.push(v);
        continue;
      }
      const z = Math.max(p.top, post.z + (best.need ?? 0)) + (best.need === undefined ? 2 : 0);
      const line: V3[] = [[post.at[0], post.at[1], post.z], [post.at[0], post.at[1], z], [p.cg[0], p.cg[1], z], p.cg];
      for (let i = 1; i < line.length; i++) all.push(line[i - 1]!, line[i]!);
    }
    return LiftBoard.lineSet(all);
  }
  /** 나눈 크레인 하나(129차): 차지하는 크기와, 맡은 부재마다 선 하나. 붐의 길을 모두 그리면 겹쳐 알아볼 수 없다 */
  teamWires(c: LiftCrew['mates'][number]): Pick<LineSet3d, 'origin' | 'positions'> | null {
    return LiftBoard.lineSet([...bodyLines(c), ...c.own.flatMap(({ piece }): V3[] => [[c.post.at[0], c.post.at[1], c.post.z], piece.cg])]);
  }
  private static lineSet(all: readonly V3[]): Pick<LineSet3d, 'origin' | 'positions'> | null {
    const [origin] = all;
    return origin ? { origin, positions: Float32Array.from(all.flatMap((p) => p.map((v, i) => v - origin[i]!))) } : null;
  }
  /** 이슈에 붙일 부재: 처음 연 파일의 것 */
  owner = ({ piece }: Pick<LiftResult, 'piece'>): ExpressId => (fileOf(piece.id) ? 0 : piece.id);
}
