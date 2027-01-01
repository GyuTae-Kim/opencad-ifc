/**
 * 덕트·배관 행거의 표와 그림(126차, 순수 — DOM 없음): 층 · 계통 · 크기마다의 수와 달대의 길이, 행거마다의 자리, 달 데가 없어 간격을 넘긴 데, 셈하지 않은 것, 층마다의 평면, 모형에 얹을 선. 모으고 셈하는 것은 hangjobs.ts, 넣은 값은 hangbook.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells.
 *
 * - 번호: 줄은 L1, 행거는 H1(낮은 층부터, 층 안에서는 줄의 차례로), 간격을 넘긴 데는 X1. 그려진 행거도 차례에 든다
 * - 자리는 줄의 처음 끝에서 관을 따라 잰 것이다. 평면에서 처음 끝에 동그라미를 둔다
 * - 달대의 길이: 하나면 관의 윗면에서, 둘이면 밑면에서 다는 데의 밑까지다. 보의 옆이면 보의 밑까지다
 * - 무게를 견디는지, 지진에 괜찮은지, 어느 규정에 맞는지는 말하지 않는다
 */
import type { LineSet3d } from 'opencad-viewer3d';
import type { ExpressId, ModelIndexData } from '../contracts';
import { shadowOf } from './areajobs';
import type { HangMark } from './ceilingjobs';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { coordDecimals } from './dxf';
import { isFoot, sayer, type Say } from './footinch';
import { fmtCount } from './format';
import { KIND_WORDS, ROOM, spanText } from './hangbook';
import { type HangGap, type HangOne, type HangResult, type HangRun, type HangsFound, roomAt } from './hangjobs';
import type { HangHost, HangWhy, V3 } from './hangtop';
import type { JoineryFloor } from './joinery';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { loopsIn, type Segs } from './planarea';
import { fileOf, type Paced, type PlanCut } from './plancut';
import { clipped, PlanTags } from './plantags';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { type Box, boxOf } from './shelf';
import { tableCells, type Table } from './thermsheet';

const LAYER = 'IfcDiscreteAccessory';
export const WHY_WORDS: Readonly<Record<HangWhy, string>> = { none: '위에 아무것도 없음', hole: '바닥판의 구멍이나 샤프트 밑', edge: '바닥판이나 보의 가에 걸림', body: '다른 것에 막힘', inside: '벽이나 바닥판 속을 지남', ceiling: '천장판에 막힘', barred: '달지 않기로 한 데' };
const HOST_WORDS: Readonly<Record<HangHost, string>> = { floor: '바닥판 밑', beam: '보 밑', side: '보 옆' };

/** 행거 하나와 그 번호 */
export interface HangPost {
  no: string;
  one: HangOne;
  run: HangRun;
  result: HangResult;
  /** 앞 행거와의 사이(관을 따라). 처음 것이면 없다 */
  gap?: number;
  room: string;
}
/** 간격을 넘긴 데 하나 */
export interface HangHole {
  no: string;
  gap: HangGap;
  run: HangRun;
  result: HangResult;
  /** 두 가의 자리(장면 m) */
  line: [V3, V3];
}
/** 한 층에서 계통과 종류와 크기가 같은 것들 */
interface HangSum {
  run: HangRun;
  long: number;
  posts: HangPost[];
}
const same = (a: HangRun, b: HangRun): boolean => (a.floor?.key ?? '') === (b.floor?.key ?? '') && a.system === b.system && a.kind === b.kind && a.round === b.round && a.steep === b.steep && Math.abs(a.w - b.w) < 5e-4 && Math.abs(a.h - b.h) < 5e-4;

/** 끝자리만 다른 것은 같은 크기로 */
const apart = (x: number, y: number): number => (Math.abs(x - y) < 5e-4 ? 0 : x - y);

export class HangBoard {
  readonly posts: HangPost[];
  readonly holes: HangHole[];
  readonly sums: HangSum[] = [];
  /** 줄마다의 번호(found.results의 차례) */
  readonly names = new Map<HangResult, string>();
  readonly counts: { lines: number; fresh: number; drawn: number; far: number; moved: number; more: number; brief: number };
  readonly say: Say;
  /** 장면 좌표에 더하면 파일의 좌표(m)가 되는 것 */
  shift: readonly [number, number, number] = [0, 0, 0];
  private readonly unit: { name: string; toMetre: number };
  private readonly shades = new Map<string, Segs[]>();
  constructor(readonly found: HangsFound, unit: ModelIndexData['lengthUnit']) {
    const k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1;
    this.unit = { name: unit.name, toMetre: k };
    const words = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (row, total) => words(row.map((v) => v / k), total === undefined ? total : total / k);
    const { site, results } = found;
    const { runs, lines } = site;
    const head = (r: HangResult): HangRun => runs[lines[r.line]!.pieces[0]!.run]!;
    const ranked = [...results].sort((a, b) => ((x, y) => (x.floor?.z ?? Infinity) - (y.floor?.z ?? Infinity) || (x.floor?.key ?? '').localeCompare(y.floor?.key ?? '') || x.system.localeCompare(y.system, 'en', { numeric: true }))(head(a), head(b)) || a.line - b.line);
    this.posts = [];
    this.holes = [];
    const hosts = new Set<ExpressId>();
    ranked.forEach((result, i) => {
      this.names.set(result, `L${i + 1}`);
      result.at.forEach((one, n) => {
        for (const r of one.rods ?? []) if (r.by !== 'floor') hosts.add(r.id);
        this.posts.push({ no: `H${this.posts.length + 1}`, one, run: runs[one.run]!, result, ...(n ? { gap: one.t - result.at[n - 1]!.t } : {}), room: ((r) => (r ? [r.fact.number, r.fact.name === r.fact.number ? '' : r.fact.name].filter(Boolean).join(' ') : ''))(roomAt(site, one.at)) });
      });
      for (const gap of result.gaps) {
        const line: [V3, V3] = [this.spot(result, gap.from), this.spot(result, gap.to)];
        this.holes.push({ no: `X${this.holes.length + 1}`, gap, run: runs[lines[result.line]!.pieces.reduce((m, p) => (p.from <= gap.from + 1e-6 ? p : m)).run]!, result, line });
      }
      for (const p of result.brief ? [] : lines[result.line]!.pieces) ((run) => ((s) => void (s.long += run.long))(this.sumOf(run)))(runs[p.run]!);
    });
    for (const p of this.posts) this.sumOf(p.run).posts.push(p);
    this.sums.sort((a, b) => (a.run.floor?.z ?? Infinity) - (b.run.floor?.z ?? Infinity) || a.run.system.localeCompare(b.run.system, 'en', { numeric: true }) || (a.run.kind ?? '').localeCompare(b.run.kind ?? '') || apart(a.run.size, b.run.size) || apart(a.run.h, b.run.h) || Number(a.run.steep) - Number(b.run.steep));
    const fresh = this.posts.filter((p) => !p.one.drawn);
    this.counts = { lines: results.length, fresh: fresh.length, drawn: this.posts.length - fresh.length, far: fresh.filter((p) => p.one.far).length, moved: fresh.filter((p) => p.one.moved).length, more: results.reduce((n, r) => n + Math.max(0, r.at.length - r.least), 0), brief: results.filter((r) => r.brief).length };
    this.beams = [...hosts];
  }
  private readonly beams: readonly ExpressId[];
  private sumOf(run: HangRun): HangSum {
    return this.sums.find((s) => same(s.run, run)) ?? ((s) => (this.sums.push(s), s))({ run, long: 0, posts: [] } as HangSum);
  }
  /** 줄을 따라 t의 자리 */
  private spot({ line }: HangResult, t: number): V3 {
    const { runs, lines } = this.found.site;
    const { pieces } = lines[line]!;
    const p = pieces.find((x) => t <= x.to + 1e-9) ?? pieces.at(-1)!;
    const { ends, long } = runs[p.run]!;
    const s = (p.flip ? p.to - t : t - p.from) / long;
    return [0, 1, 2].map((k) => ends[0][k]! + (ends[1][k]! - ends[0][k]!) * s) as V3;
  }
  one(v: number): string {
    return this.say([v])[0]!;
  }
  long(v: number): string {
    return isFoot(this.unit.toMetre) ? this.one(v) : `${this.one(v)} ${this.unit.name}`;
  }
  private get measure(): string {
    return isFoot(this.unit.toMetre) ? 'ft-in' : this.unit.name;
  }
  size({ round, w, h }: Pick<HangRun, 'round' | 'w' | 'h'>): string {
    return round ? `Ø${this.one(w)}` : `${this.one(w)}×${this.one(h)}`;
  }
  kind({ kind, steep }: HangRun): string {
    return [uiText(kind ? KIND_WORDS[kind] : '갈래 모름'), ...(steep ? [uiText('세운 것')] : [])].join(' · ');
  }
  system(s: string): string {
    return s || uiText('계통 없음');
  }
  runName(r: HangRun): string {
    return r.name || r.type || this.kind(r);
  }
  private who(id: ExpressId): string {
    return id ? ((w) => w.name || w.cls)(this.found.site.around.whom(id)) : '';
  }
  /** 달대의 길이: 둘이 같으면 하나만 */
  rods({ rods }: HangOne): string {
    const l = [...new Set((rods ?? []).map((r) => this.one(r.high - r.low)))];
    return l.join(' / ');
  }
  private host({ rods }: HangOne): string {
    return [...new Set((rods ?? []).map((r) => `${uiText(HOST_WORDS[r.by])} (${this.who(r.id)})`))].join(' / ');
  }
  why(l: readonly { why: HangWhy; id: ExpressId }[]): string {
    const by = new Map<HangWhy, string[]>();
    for (const { why, id } of l) ((own, name) => name && !own.includes(name) && own.push(name))(by.get(why) ?? by.set(why, []).get(why)!, this.who(id));
    const text = [...by].map(([why, names]) => uiText(WHY_WORDS[why]) + (names.length ? `: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` +${fmtCount(names.length - 3)}` : ''}` : ''));
    return text.join(' · ') || uiText('이음쇠 사이가 좁아 달 자리가 없음');
  }
  /** 행거의 비고 */
  note({ one }: HangPost): string {
    const u = uiText;
    return [
      ...(one.drawn ? [`${u('그려진 행거')}: ${this.who(one.drawn)}`] : []),
      ...(one.far ? [u('달대가 넣은 길이보다 긺')] : []),
      ...(one.moved ? [`${u('옮긴 거리')} ${this.long(Math.abs(one.moved.by))} (${this.why([one.moved])})`] : []),
    ].join(' · ');
  }
  /** 넘긴 데를 한 줄로 */
  told({ gap }: HangHole): string {
    const u = uiText;
    const long = gap.end === 1 ? gap.to - gap.from : gap.end === 0 ? gap.to : gap.to - gap.from;
    return [`${u(gap.end === 'both' ? '하나도 달 수 없음' : gap.end === undefined ? '두 행거의 사이' : '끝에서 첫 행거까지')} ${this.long(long)}`, ...(gap.end === 'both' ? [] : [`${u('넘지 말 거리')} ${this.long(gap.most)}`]), this.why(gap.by)].join(' · ');
  }
  place(h: Pick<HangHole, 'run' | 'result'>): string {
    return [h.run.floor?.name ?? '', this.names.get(h.result) ?? '', this.runName(h.run), this.size(h.run)].filter(Boolean).join(' · ');
  }

  notes(): string[] {
    const u = uiText;
    const { site, set, left, stray, idle } = this.found;
    const n = fmtCount;
    const { counts: c } = this;
    const bent = site.mute.filter((m) => m.bent).length;
    return [
      u('간격은 관을 따라 이음쇠를 지나며 이어서 쟀습니다. 곧은 줄마다 간격을 넘지 않는 가장 적은 수를 고르게 나눈 자리입니다.'),
      u('꺾이거나 갈라지는 이음쇠에서는 그 가운데에서 첫 행거까지가 저마다 간격의 절반 안입니다.'),
      u(`둥근 것은 가운데에 달대 하나, 그 밖은 양쪽에 둘로 보았습니다. 달대는 다른 것에서 ${this.long(set.room ?? ROOM)} 떨어집니다.`),
      u('달대의 길이는 하나면 관의 윗면에서, 둘이면 밑면에서 다는 데의 밑까지입니다. 보온이 있으면 보온의 겉에서 쟀습니다.'),
      ...(set.side === undefined ? [] : [u('보의 옆에 다는 달대는 보의 밑까지의 길이입니다. 옆면에 박는 만큼은 더 깁니다.')]),
      ...(set.pierce ? [u('천장판은 뚫고 올라가는 것으로 보았습니다.')] : []),
      ...(this.posts.some((p) => p.run.steep) ? [u('세운 관은 자리와 수만 냈습니다. 벽이나 바닥판에 어떻게 잡는지는 보지 않았습니다.')] : []),
      ...(set.skip ? [`${u('막는 것으로 보지 않은 것의 말:')} ${set.skip}`] : []),
      ...(c.brief ? [u(`넣은 길이보다 짧아 달지 않은 토막 ${n(c.brief)}개. 양쪽의 첫 행거를 그만큼 가까이 두었습니다.`)] : []),
      ...(c.more ? [u(`막힌 데를 피하느라 더 든 행거 ${n(c.more)}개`)] : []),
      ...(left ? [u(`빼는 말이 든 관 ${n(left)}개는 넣지 않았습니다.`)] : []),
      ...(site.mute.length - bent ? [u(`형상이 없거나 단면을 재지 못해 셈하지 않은 것 ${n(site.mute.length - bent)}개`)] : []),
      ...(bent ? [u(`굽어 있어 셈하지 않은 것 ${n(bent)}개. 거기 이어진 끝은 열린 끝으로 보았습니다.`)] : []),
      ...(stray ? [u(`그려진 행거 가운데 어느 관에도 닿지 않은 것 ${n(stray)}개`)] : []),
      ...site.bare.map((b) => u(`${b.floor?.name ?? '-'}: 형상이 없는 바닥판이나 보 ${n(b.count)}개가 어디에 있는지 모릅니다.`)),
      ...(idle.length ? [`${u('쓰이지 않은 줄(맞는 것이 없거나 앞의 줄에 먼저 맞음):')} ${idle.map((r) => `${r.what} ${spanText(r, this.unit.toMetre)}`).join(' · ')}`] : []),
      ...(site.files.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.files.join(' · ')}`] : []),
      u('행거와 바닥판이 무게를 견디는지, 지진에 괜찮은지, 어느 규정에 맞는지는 말하지 않습니다.'),
    ];
  }
  /** 두 판을 견줄 때: 층 · 계통 · 크기마다 */
  totals(): { key: string; name: string; text: string }[] {
    return this.sums.map((s) => ((name) => ({ key: name, name, text: [uiText(`행거 ${fmtCount(s.posts.length)}개`), ...((l) => (l ? [`${uiText('달대의 길이')} ${l}`] : []))(this.span(s.posts))].join(', ') }))([s.run.floor?.name ?? '', this.system(s.run.system), this.kind(s.run), this.size(s.run)].filter(Boolean).join(' · ')));
  }
  /** 달대의 길이의 가장 짧은 것과 긴 것 */
  private span(posts: readonly HangPost[]): string {
    const l = posts.flatMap((p) => (p.one.rods ?? []).map((r) => r.high - r.low));
    if (!l.length) return '';
    const [a, b] = [this.one(l.reduce((x, y) => Math.min(x, y))), this.one(l.reduce((x, y) => Math.max(x, y)))];
    return a === b ? a : `${a} ~ ${b}`;
  }
  /** 간격이 비어 셈하지 않은 것들: 갈래와 크기마다 */
  blanks(): { run: HangRun; count: number }[] {
    const { runs } = this.found.site;
    const out: { run: HangRun; count: number }[] = [];
    for (const { run } of this.found.blank) ((r) => ((own) => (own ? own.count++ : out.push({ run: r, count: 1 })))(out.find((o) => o.run.kind === r.kind && o.run.round === r.round && o.run.steep === r.steep && Math.abs(o.run.w - r.w) < 5e-4 && Math.abs(o.run.h - r.h) < 5e-4)))(runs[run]!);
    return out.sort((a, b) => (a.run.kind ?? '').localeCompare(b.run.kind ?? '') || apart(a.run.size, b.run.size) || Number(a.run.steep) - Number(b.run.steep));
  }

  tables(): Table[] {
    const u = uiText;
    const { found: { set }, posts, holes, sums } = this;
    const m = ` (${this.measure})`;
    const count = (n: number): string => u(`모두 ${fmtCount(n)}개`);
    const t = (v: number | undefined): string => (v === undefined ? u('보지 않음') : this.long(v));
    const blanks = this.blanks();
    return [
      {
        mark: u('층과 계통과 크기마다의 행거'), count: count(posts.length),
        heads: [u('층'), u('계통'), u('종류'), u('크기') + m, u('관의 길이') + m, u('더할 행거'), u('그려진 행거'), u('달대의 수'), u('달대의 길이') + m, u('달대 길이의 합') + m],
        rows: sums.map(({ run, long, posts: own }) => ((rods) => [run.floor?.name ?? '', this.system(run.system), this.kind(run), this.size(run), this.one(long), fmtCount(own.filter((p) => !p.one.drawn).length), ((n) => (n ? fmtCount(n) : ''))(own.filter((p) => p.one.drawn).length), rods.length ? fmtCount(rods.length) : '', this.span(own), rods.length ? this.one(rods.reduce((s, v) => s + v, 0)) : ''])(own.flatMap((p) => (p.one.rods ?? []).map((r) => r.high - r.low)))),
      },
      ...(holes.length ? [{
        mark: u('달 데가 없어 간격을 넘긴 데'), count: count(holes.length),
        heads: [u('번호'), u('줄'), u('층'), u('관'), u('크기') + m, u('벌어진 거리') + m, u('넘지 말 거리') + m, u('까닭')],
        rows: holes.map((h) => [h.no, this.names.get(h.result)!, h.run.floor?.name ?? '', this.runName(h.run), this.size(h.run), this.one(h.gap.to - h.gap.from), h.gap.end === 'both' ? '-' : this.one(h.gap.most), this.why(h.gap.by)]),
      }] : []),
      ...(posts.length ? [{
        mark: u('행거마다의 자리'), count: count(posts.length),
        heads: [u('번호'), u('줄'), u('층'), u('방'), u('관'), u('크기') + m, u('처음 끝에서') + m, u('앞 행거와의 사이') + m, u('달대의 길이') + m, u('다는 데'), u('비고')],
        rows: posts.map((p) => [p.no, this.names.get(p.result)!, p.run.floor?.name ?? '', p.room, this.runName(p.run), this.size(p.run), this.one(p.one.t), p.gap === undefined ? '' : this.one(p.gap), this.rods(p.one), this.host(p.one), this.note(p)]),
      }] : []),
      ...(blanks.length ? [{
        mark: u('간격이 비어 셈하지 않은 것'), count: '', heads: [u('종류'), u('크기') + m, u('줄의 수')],
        rows: blanks.map((b) => [this.kind(b.run), this.size(b.run), fmtCount(b.count)]),
      }] : []),
      {
        mark: u('셈한 조건'), count: '', heads: [u('무엇'), u('값')],
        rows: [
          ...(set.rows ?? []).map((r) => [`${u('간격')}: ${r.what === '*' ? u('모두') : r.what}${r.from === undefined && r.to === undefined ? '' : ` ${spanText(r, this.unit.toMetre)}`}`, [...(r.gap === undefined ? [] : [`${u('눕힌 관')} ${this.long(r.gap)}`]), ...(r.rise === undefined ? [] : [`${u('세운 관')} ${this.long(r.rise)}`])].join(' · ')]),
          [u('끝과 기기에서 첫 행거까지'), t(set.tip)], [u('꺾이거나 갈라지는 이음쇠에서 첫 행거까지'), set.bend === undefined ? u('간격의 절반') : t(set.bend)], [u('이음쇠와 끝에서 띄우는 거리'), t(set.near)], [u('달지 않는 짧은 토막'), t(set.short)], [u('달대의 가장 긴 길이'), t(set.most)],
          [u('다는 데'), [...(set.noSlab ? [] : [u('바닥판 밑')]), ...(set.noBeam ? [] : [u('보 밑')]), ...(set.side === undefined ? [] : [`${u('보 옆')} ${this.long(set.side)}`])].join(' · ') || '-'],
        ],
      },
    ];
  }

  private get id(): ExpressId {
    const { runs, lines } = this.found.site;
    return (runs[lines[0]?.pieces[0]?.run ?? 0] ?? { id: 0 }).id;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id, found: { site: { runs, lines } } } = this;
    const [first, ...rest] = this.tables().map((x) => tableCells([x], { id, layer: LAYER }, pen, room));
    const floors = [...new Map(this.found.results.flatMap((r) => lines[r.line]!.pieces.map((p) => runs[p.run]!.floor)).map((f) => [f?.key ?? '', f])).values()].sort((a, b) => (a?.z ?? Infinity) - (b?.z ?? Infinity));
    const plans = floors.map((f) => ((own) => kindCell({ id, layer: LAYER, plate: (...at) => plaque(...at), heads: [], lines: [], rows: [], mark: `${f?.name ?? uiText('층 없음')} ${uiText('행거 평면')}`, count: uiText(`행거 ${fmtCount(own.length)}개`), art: this.plan(f, own, pen) }, pen))(this.posts.filter((p) => (p.run.floor?.key ?? '') === (f?.key ?? ''))));
    // 표와 평면을 한 줄에 놓으면 높은 평면만큼 표의 위가 빈다: 평면끼리만 나란히 둔다
    return [...[...first!].map((c) => ({ ...c, alone: true as const })), ...plans, ...rest.flat().map((c) => ({ ...c, alone: true as const }))];
  }
  /** 그 층의 벽과 기둥, 행거를 단 보를 위에서 본 둘레 */
  private shade(floor: JoineryFloor | null, beams: boolean): Segs[] {
    const key = `${floor?.key ?? ''} ${beams}`;
    const { around } = this.found.site;
    return this.shades.get(key) ?? this.shades.set(key, around.things.filter((t) => (beams ? this.beams.includes(t.of) : t.role === 'wall' && !!floor && around.floorOf(t.id)?.key === floor.key)).map((t) => shadowOf(t.el))).get(key)!;
  }
  /** 한 층의 평면 */
  private plan(floor: JoineryFloor | null, own: readonly HangPost[], pen: Lettering): KindCell['art'] {
    const { id, found: { results, site: { runs, lines } } } = this;
    const t = DIM * pen.size;
    const key = floor?.key ?? '';
    const pieces = results.flatMap((r) => lines[r.line]!.pieces.map((p) => ({ r, run: runs[p.run]! }))).filter(({ run }) => (run.floor?.key ?? '') === key);
    const holes = this.holes.filter((h) => (h.run.floor?.key ?? '') === key);
    const [x0, y0, x1, y1] = boxOf([...pieces.flatMap(({ run: { ends: [p, q] } }) => [p[0], p[1], q[0], q[1]]), ...own.flatMap((p) => [p.one.at[0], p.one.at[1]])]);
    const pad = 5 * t;
    const near = (l: readonly Segs[]): Segs[] => l.filter((s) => s.length && ((b) => b[0] < x1 + 1 && b[2] > x0 - 1 && b[1] < y1 + 1 && b[3] > y0 - 1)(boxOf(s)));
    const walls = near(this.shade(floor, false));
    const beams = near(this.shade(floor, true));
    const legend = [uiText('더할 행거'), ...(own.some((p) => p.one.drawn) ? [uiText('그려진 행거')] : []), ...(holes.length ? [uiText('간격을 넘긴 데')] : []), uiText('줄의 처음 끝')];
    return {
      wide: Math.max(x1 - x0 + 2 * pad, (3.4 + legend.reduce((m, s) => Math.max(m, pen.wide(s)), 0)) * t), high: y1 - y0 + 2 * pad, below: (1.7 * legend.length + 0.4) * t, over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
        type Sign = NonNullable<PlanCut['signs']>[number];
        const frame: Box = [x0 + dx - pad, y0 + dy - pad, x1 + dx + pad, y1 + dy + pad];
        const under = (l: readonly Segs[], layer: string): Sign => ({ id, layer, lines: l.flatMap((s) => loopsIn(s).flatMap((p) => clipped(p, dx, dy, frame))), texts: [] });
        const thin: Sign = { id, layer: 'IfcDistributionElement', lines: [], texts: [] };
        const bold: Sign = { id, layer: LAYER, lines: [], texts: [], bold: true };
        const tags = new PlanTags(thin, frame, pen, t);
        const go = (p: Readonly<V3>): [number, number] => [p[0] + dx, p[1] + dy];
        const ring = ([cx, cy]: readonly [number, number], r: number): { points: number[]; closed: boolean } => ({ points: Array.from({ length: 16 }, (_, k) => [cx + r * Math.cos((k * Math.PI) / 8), cy + r * Math.sin((k * Math.PI) / 8)]).flat(), closed: true });
        for (const { run } of pieces) {
          const [[ax, ay], [bx, by]] = [go(run.ends[0]), go(run.ends[1])];
          const long = Math.hypot(bx - ax, by - ay);
          const [w, h] = [run.w / 2, run.h / 2];
          if (run.steep) {
            thin.lines.push(run.round ? ring([ax, ay], w) : { points: [ax - w, ay - h, ax + w, ay - h, ax + w, ay + h, ax - w, ay + h], closed: true });
            tags.block([ax - w, ay - h, ax + w, ay + h]);
            continue;
          }
          const [ux, uy] = [((bx - ax) / long) * w, ((by - ay) / long) * w];
          thin.lines.push({ points: [ax + uy, ay - ux, bx + uy, by - ux, bx - uy, by + ux, ax - uy, ay + ux], closed: true });
          const n = Math.max(1, Math.ceil(long / t));
          for (let i = 0; i <= n; i++) ((px, py) => tags.block([px - Math.abs(uy), py - Math.abs(ux), px + Math.abs(uy), py + Math.abs(ux)]))(ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n);
        }
        /** 관을 가로지르는 쪽 */
        const across = (run: HangRun): [number, number] => (run.steep ? [Math.SQRT1_2, Math.SQRT1_2] : [0 - run.body.way[1], run.body.way[0]]);
        for (const { line, run } of holes) {
          const [a, b] = [go(line[0]), go(line[1])];
          const [nx, ny] = across(run);
          for (const s of [1, -1]) ((o) => bold.lines.push({ points: [a[0] + nx * o, a[1] + ny * o, b[0] + nx * o, b[1] + ny * o], closed: false }))(s * (run.w / 2 + 0.25 * t));
        }
        for (const { one: { at, drawn }, run } of own) {
          const [[cx, cy], [nx, ny]] = [go(at), across(run)];
          const o = run.w / 2 + 0.5 * t;
          (drawn ? thin : bold).lines.push({ points: [cx - nx * o, cy - ny * o, cx + nx * o, cy + ny * o], closed: false });
          if (drawn) thin.lines.push(ring([cx, cy], 0.3 * t));
        }
        for (const r of new Set(pieces.map((p) => p.r))) if (!r.brief) ((c) => thin.lines.push(ring(c, 0.35 * t)))(go(this.spot(r, 0)));
        const around = ([cx, cy]: readonly [number, number], text: string, run: HangRun, far: readonly number[]): [number, number][] => ((n, w) => far.flatMap((d) => [1, -1].map((s): [number, number] => ((o) => [cx + n[0] * o, cy + n[1] * o])(s * (run.w / 2 + d * t + (Math.abs(n[0]) * w + Math.abs(n[1]) * 1.2 * t) / 2)))))(across(run), pen.wide(text) * t);
        for (const h of holes) ((c) => tags.put(h.no, c, around(c, h.no, h.run, [0.8, 2, 3.5, 5]), true))(go([0, 1, 2].map((k) => (h.line[0][k]! + h.line[1][k]!) / 2) as V3));
        for (const p of own) ((c) => tags.put(p.no, c, around(c, p.no, p.run, [0.7, 1.9, 3.1, 4.3]), true))(go(p.one.at));
        legend.forEach((text, i) => {
          const y = base - (1.1 + 1.7 * i) * t;
          const mid: [number, number] = [x + 1.1 * t, y];
          if (text === uiText('줄의 처음 끝')) thin.lines.push(ring(mid, 0.35 * t));
          else if (text === uiText('간격을 넘긴 데')) bold.lines.push(...[0.25, -0.25].map((s) => ({ points: [x, y + s * t, x + 2.2 * t, y + s * t], closed: false })));
          else {
            (i ? thin : bold).lines.push({ points: [mid[0], y - 0.5 * t, mid[0], y + 0.5 * t], closed: false });
            if (i) thin.lines.push(ring(mid, 0.3 * t));
          }
          thin.texts.push({ text, x: x + 3 * t + (pen.wide(text) * t) / 2, y, height: t, width: pen.wide(text) * t, left: true });
        });
        sheet.signs!.push(under(walls, 'IfcWall'), under(beams, 'IfcBeam'), thin, bold);
      },
    };
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen, room), { id: this.id, layer: LAYER, notes: this.notes() }, this.unit.toMetre, pen, room);
  }
  /** CSV: 행거 · 간격을 넘긴 데 · 간격이 비어 셈하지 않은 것마다 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { toMetre: k } = this.unit;
    const unit = ` (${isFoot(k) ? 'ft' : this.unit.name})`;
    const len = (v: number | undefined): number | null => (v === undefined ? null : Number((v / k).toFixed(Math.max(0, coordDecimals(k)))));
    const house = (f: JoineryFloor | null): [string, string] => [f?.house ?? '', !f ? '' : f.house && f.name.startsWith(`${f.house} · `) ? f.name.slice(f.house.length + 3) : f.name];
    const at = (p: Readonly<V3>): (number | null)[] => [0, 1, 2].map((i) => len(p[i]! + this.shift[i]!));
    const head = (r: HangRun): (string | number | null)[] => [...house(r.floor), this.system(r.system), this.kind(r), this.runName(r), len(r.w), r.round ? null : len(r.h)];
    return [
      [u('구분'), u('번호'), u('줄'), u('건물'), u('층'), u('계통'), u('종류'), u('관'), u('폭이나 지름') + unit, u('높이') + unit, u('방'), u('처음 끝에서') + unit, u('앞 행거와의 사이') + unit, u('달대의 수'), u('달대의 길이') + unit, u('둘째 달대의 길이') + unit, u('다는 데'), u('넘지 말 거리') + unit, u('수'), u('비고'), `X${unit}`, `Y${unit}`, `Z${unit}`],
      ...this.posts.map((p): (string | number | null)[] => ((rods) => [u(p.one.drawn ? '그려진 행거' : '더할 행거'), p.no, this.names.get(p.result)!, ...head(p.run), p.room, len(p.one.t), len(p.gap), rods.length || null, len(rods[0]), len(rods[1]), this.host(p.one), null, null, this.note(p), ...at(p.one.at)])((p.one.rods ?? []).map((r) => r.high - r.low))),
      ...this.holes.map((h): (string | number | null)[] => [u('간격을 넘긴 데'), h.no, this.names.get(h.result)!, ...head(h.run), '', len(h.gap.from), len(h.gap.to - h.gap.from), null, null, null, '', h.gap.end === 'both' ? null : len(h.gap.most), null, this.told(h), ...at(h.line[0])]),
      ...this.blanks().map(({ run, count }): (string | number | null)[] => [u('간격이 비어 셈하지 않은 것'), '', '', '', '', '', this.kind(run), '', len(run.w), run.round ? null : len(run.h), '', null, null, null, null, null, '', null, count, '', null, null, null]),
    ];
  }

  /** 천장도에 함께 그릴 것 */
  marks(): HangMark[] {
    return this.posts.map(({ no, one: { at, drawn }, run }) => ({ no, at: [at[0], at[1]], way: run.steep ? [Math.SQRT1_2, Math.SQRT1_2] : [0 - run.body.way[1], run.body.way[0]], half: run.w / 2, floor: run.floor?.key ?? '', drawn: !!drawn }));
  }
  /** 모형에서 볼 요소들: 그 줄의 관들과 다는 데와 막는 것 */
  near(results: readonly HangResult[]): ExpressId[] {
    const { runs, lines } = this.found.site;
    return [...new Set(results.flatMap((r) => [...lines[r.line]!.pieces.map((p) => runs[p.run]!.id), ...r.at.flatMap((a) => [...(a.drawn ? [a.drawn] : []), ...(a.rods ?? []).filter((x) => x.by !== 'floor').map((x) => x.id)]), ...r.gaps.flatMap((g) => g.by.flatMap((b) => (b.id ? [b.id] : [])))]))];
  }
  /** 달대와 행거의 자리와 넘긴 데를 선으로 */
  wires(results: readonly HangResult[]): Pick<LineSet3d, 'origin' | 'positions'> | null {
    const own = new Set(results);
    const all: V3[] = [];
    for (const { one, run, result } of this.posts) {
      if (!own.has(result)) continue;
      const { at } = one;
      const { body: { way: [x, y], left, right, up, down } } = run;
      const side = (off: number, z: number): V3 => [at[0] - y * off, at[1] + x * off, z];
      const rods = one.rods ?? [];
      for (const r of rods) all.push(side(r.off, r.low), side(r.off, r.high));
      // 받침: 달대가 둘이면 밑의 가로대, 아니면 관을 두른 네모
      if (rods.length > 1) all.push(side(rods[0]!.off, rods[0]!.low), side(rods[1]!.off, rods[1]!.low));
      else if (run.steep) all.push([at[0] - left, at[1], at[2]], [at[0] + right, at[1], at[2]], [at[0], at[1] - left, at[2]], [at[0], at[1] + right, at[2]]);
      else ((l) => l.forEach((p, i) => all.push(p, l[(i + 1) % l.length]!)))([side(0 - left, at[2] - down), side(right, at[2] - down), side(right, at[2] + up), side(0 - left, at[2] + up)]);
    }
    for (const h of this.holes) if (own.has(h.result)) all.push(...h.line);
    const [origin] = all;
    return origin ? { origin, positions: Float32Array.from(all.flatMap((p) => p.map((v, i) => v - origin[i]!))) } : null;
  }
  /** 이슈에 붙일 부재: 처음 연 파일의 것 */
  owner = (r: HangResult): ExpressId => this.found.site.lines[r.line]!.pieces.map((p) => this.found.site.runs[p.run]!.id).find((id) => !fileOf(id)) ?? 0;
  /** 달대가 넣은 길이보다 긴 것들을 줄마다 */
  longs(): { result: HangResult; posts: HangPost[] }[] {
    const by = new Map<HangResult, HangPost[]>();
    for (const p of this.posts) if (p.one.far) (by.get(p.result) ?? by.set(p.result, []).get(p.result)!).push(p);
    return [...by].map(([result, posts]) => ({ result, posts }));
  }
  tellLong(posts: readonly HangPost[]): string {
    return `${uiText('달대의 길이')} ${this.span(posts)} · ${uiText('넣은 길이')} ${this.long(this.found.set.most!)} · ${posts.slice(0, 6).map((p) => p.no).join(', ')}${posts.length > 6 ? ` +${fmtCount(posts.length - 6)}` : ''}`;
  }
}
