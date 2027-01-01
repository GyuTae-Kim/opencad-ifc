/**
 * 감지기와 스프링클러가 닿는 범위의 표와 그림(122차, 순수 — DOM 없음): 방마다의 결과, 비는 데, 벗어난 간격, 방을 모르는 기구, 규칙마다의 층의 평면, 모형에 얹을 면. 모으는 것은 reachjobs.ts, 셈은 reachgauge.ts, 규칙은 reachbook.ts.
 *
 * - 번호: 기구는 D1(낮은 층부터, 층 안에서는 위에서 아래로), 비는 데는 G1(표의 차례)
 * - 평면: 규칙과 층마다 하나. 벽과 방의 테두리, 기구(점과 번호), 닿는 데의 테두리(막힌 데에서 끊긴다), 비는 데(빗금과 번호), 벗어난 짝과 벽(굵은 선)
 * - 규칙에 걸린 기구나 방이 없는 것, 보지 않은 칸, 방을 모르는 기구, 형상이 없는 벽과 방은 저마다 적는다: 보지 않은 것을 덮였다고 하지 않는다
 * - 길이는 파일의 길이 단위, 넓이는 m²다. 넣은 값과 견줄 뿐이고 어느 규정에 맞는지는 말하지 않는다
 */
import earcut from 'earcut';
import type { LineSet3d, Mesh3d } from 'opencad-viewer3d';
import type { ExpressId, ModelIndexData } from '../contracts';
import { patchesOf } from './areagauge';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { coordDecimals } from './dxf';
import { isFoot, sayer, type Say } from './footinch';
import { fmtCount, fmtNum } from './format';
import type { JoineryFloor } from './joinery';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { Cover, loopsIn, segsOf } from './planarea';
import { fileOf, type Paced, type PlanCut, type PlanLine } from './plancut';
import { clipped, PlanTags } from './plantags';
import { strokesIn } from './progsheet';
import { BLOCK_WORDS, LOW, type ReachRule, type Span, WAY_WORDS } from './reachbook';
import type { P2 } from './reachgauge';
import { type LooseWhy, type ReachesFound, type ReachEye, type ReachGap, type ReachOff, type ReachRow, type ReachState, rimIn } from './reachjobs';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { type Box, boxOf } from './shelf';
import { tableCells, type Table } from './thermsheet';

type P3 = [number, number, number];
const LAYER = 'IfcDistributionElement';
export const STATE_WORDS: Readonly<Record<ReachState, string>> = { none: '기구가 없음', gap: '비는 데가 있음', off: '간격이 벗어남', math: '도형을 셈하지 못함', bare: '방의 형상이 없음', blind: '모름(형상이 없는 벽이 있음)', fine: '벗어난 것이 없음' };
export const OFF_WORDS: Readonly<Record<ReachOff['kind'], string>> = { close: '기구끼리 가까움', apart: '기구끼리 멂', near: '벽에 가까움', far: '벽에서 멂' };
const WHY_WORDS: Readonly<Record<LooseWhy, string>> = { out: '방 밖', hidden: '천장 속', wall: '벽 속' };
const ORDER: readonly ReachState[] = ['none', 'gap', 'off', 'math', 'bare', 'blind', 'fine'];
const m2 = (v: number): string => fmtNum(Number(v.toFixed(2)));

export interface ReachLine extends ReachRow {
  title: string;
  floor: JoineryFloor | null;
  /** 비는 데마다의 번호(gaps의 차례) */
  marks: string[];
  bad: boolean;
}

export class ReachBoard {
  readonly lines: ReachLine[];
  readonly counts: { rooms: number; eyes: number; kinds: Partial<Record<ReachState, number>>; gaps: number; loose: number; idle: number };
  readonly say: Say;
  private readonly unit: { name: string; toMetre: number };
  /** 장면 좌표에 더하면 파일의 좌표(m)가 되는 것 */
  shift: readonly [number, number, number] = [0, 0, 0];
  private readonly nos: string[];
  constructor(readonly found: ReachesFound, unit: ModelIndexData['lengthUnit']) {
    const k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1;
    this.unit = { name: unit.name, toMetre: k };
    const words = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (row, total) => words(row.map((v) => v / k), total === undefined ? total : total / k);
    const { eyes, rows, site: { lifted: { rooms } } } = found;
    const level = (f: JoineryFloor | null): number => f?.z ?? Infinity;
    const order = eyes.map((_, i) => i).sort((a, b) => level(eyes[a]!.floor) - level(eyes[b]!.floor) || Math.floor(eyes[b]!.at[1] * 2) - Math.floor(eyes[a]!.at[1] * 2) || eyes[a]!.at[0] - eyes[b]!.at[0] || eyes[a]!.id - eyes[b]!.id);
    this.nos = [];
    order.forEach((i, n) => (this.nos[i] = `D${n + 1}`));
    let gap = 0;
    const names = new Intl.Collator('en', { numeric: true });
    this.lines = rows.map((r) => {
      const room = r.lost ?? rooms[r.room]!.room;
      const title = r.lost ? [room.fact.number, room.fact.name === room.fact.number ? '' : room.fact.name].filter(Boolean).join(' ') : rooms[r.room]!.title;
      return { ...r, title: title || uiText('이름 없는 방'), floor: room.floor, marks: [] as string[], bad: r.state !== 'fine' };
    }).sort((a, b) => a.rule - b.rule || (a.floor?.house ?? '').localeCompare(b.floor?.house ?? '') || level(a.floor) - level(b.floor) || names.compare(a.title, b.title) || a.room - b.room);
    // 큰 조각부터 번호를
    for (const l of this.lines) if (l.state !== 'none') (l.gaps = [...l.gaps].sort((a, b) => b.area - a.area)), (l.marks = l.gaps.map(() => `G${++gap}`));
    const kinds: Partial<Record<ReachState, number>> = {};
    for (const l of this.lines) kinds[l.state] = (kinds[l.state] ?? 0) + 1;
    this.counts = { rooms: rows.length, eyes: eyes.length, kinds, gaps: gap, loose: eyes.filter((e) => e.room < 0).length, idle: found.counts.filter((c) => !c.eyes || !c.rooms).length };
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
  private rule(l: Pick<ReachRow, 'rule'>): ReachRule {
    return this.found.set.rules![l.rule]!;
  }
  state(l: Pick<ReachRow, 'state' | 'rule' | 'shared'>): string {
    return uiText(l.state === 'fine' && this.rule(l).reach !== undefined ? '다 덮임' : STATE_WORDS[l.state]);
  }
  no(i: number): string {
    return this.nos[i]!;
  }
  whom(i: number): string {
    return `${this.nos[i]!} ${this.found.eyes[i]!.name}`;
  }
  /** 비는 데의 가장 먼 점에서 기구까지 */
  private far(g: ReachGap): string {
    return g.eye < 0 || !Number.isFinite(g.d) ? '-' : this.one(g.d);
  }
  private why(l: Pick<ReachRow, 'rule'>, g: ReachGap): string {
    return uiText(!Number.isFinite(g.d) ? (this.rule(l).way === 'walk' ? '걸어서 닿는 기구가 없음' : '기구가 없음') : g.hidden ? '막혀서 보이지 않음' : '넣은 값보다 멂');
  }
  /** 넣은 값: 벗어난 갈래마다 */
  private limit(l: Pick<ReachRow, 'rule'>, kind: ReachOff['kind']): number {
    const { apart, wall } = this.rule(l);
    return { close: apart?.near, apart: apart?.far, near: wall?.near, far: wall?.far }[kind]!;
  }
  /** 방 하나를 한 줄로: 「덮이지 않은 데 6.96 m² · 가장 먼 점에서 D1까지 6,325 mm · 기구끼리 멂 7,210 mm (D1, D2)」 */
  told(l: ReachLine): string {
    const u = uiText;
    const far = l.gaps.filter((g) => Number.isFinite(g.d)).reduce<ReachGap | null>((m, g) => (m && m.d >= g.d ? m : g), null);
    const off = (['close', 'apart', 'near', 'far'] as const).flatMap((k) => {
      const own = l.offs.filter((o) => o.kind === k);
      if (!own.length) return [];
      const worst = own.reduce((m, o) => ((k === 'close' || k === 'near' ? (o.d ?? Infinity) < (m.d ?? Infinity) : (o.d ?? Infinity) > (m.d ?? Infinity)) ? o : m));
      return [`${u(OFF_WORDS[k])}${worst.d === undefined ? `: ${u('마주 보는 기구가 없음')}` : ` ${this.long(worst.d)} (${worst.eyes.map((i) => this.nos[i]).join(', ')})`}${own.length > 1 ? ` · ${u(`모두 ${fmtCount(own.length)}곳`)}` : ''}`];
    });
    return [
      ...(l.open ? [`${u('덮이지 않은 데')} ${m2(l.open)} m²`] : []),
      ...(l.state !== 'none' && far ? [`${u('가장 먼 점에서 기구까지')} ${this.long(far.d)} (${this.nos[far.eye]})`] : []),
      ...(l.state !== 'none' && l.gaps.some((g) => g.hidden) ? [u('막혀서 비는 데가 있음')] : []),
      ...off,
      ...this.more(l),
    ].join(' · ');
  }
  private more(l: ReachLine): string[] {
    const u = uiText;
    return [
      ...(l.broad ? [`${u('하나가 맡는 넓이가 큼')} ${m2(l.area / l.own.length)} m²`] : []),
      ...(l.shared ? [u('옆방의 기구가 덮음')] : []),
    ];
  }
  private span(s: Span | undefined): string {
    return s ? `${s.near === undefined ? '' : this.one(s.near)} ~ ${s.far === undefined ? '' : this.one(s.far)}`.trim() : uiText('보지 않음');
  }
  private block({ way, block, drop }: ReachRule): string {
    return way === 'walk' ? uiText('벽과 문') : `${uiText(BLOCK_WORDS[block])}${drop === undefined ? '' : ` ${this.one(drop)}`}`;
  }

  notes(): string[] {
    const u = uiText;
    const { found, counts: c } = this;
    const { set, site, eyes } = found;
    const rules = set.rules ?? [];
    const lack = rules.flatMap((r, i) => (found.counts[i]!.eyes ? [] : [r.what]));
    const away = rules.flatMap((r, i) => (found.counts[i]!.eyes && !found.counts[i]!.rooms ? [r.rooms] : []));
    const has = (of: (r: ReachRule) => boolean): boolean => rules.some(of);
    const loose = (w: LooseWhy): number => eyes.filter((e) => e.why === w).length;
    return [
      u('방으로 적힌 데만 보았습니다. 방으로 적히지 않은 복도나 홀은 보지 않았습니다. 닿는 값과 간격은 넣은 규칙의 것이고, 어느 규정에 맞는지는 말하지 않습니다.'),
      ...(has((r) => r.way !== 'walk' && r.block !== 'none') ? [u(`벽과 기둥과 문과 창이 막는 것으로 보았습니다. 문은 닫힌 것으로 보고, 바닥에서 ${this.long(set.low ?? LOW)}보다 낮은 벽과 칸막이는 막지 않습니다. 가구와 덕트는 막는 것으로 보지 않았습니다.`)] : []),
      ...(has((r) => r.block === 'beam') ? [u('천장에서 넣은 높이보다 내려온 보의 너머와, 높이가 그보다 많이 다른 천장의 너머는 덮지 않습니다. 보의 자리는 넓이에서 뺐습니다.')] : []),
      ...(has((r) => r.way === 'square') ? [u('정사각형은 방의 변이 가장 많이 놓인 방향에 나란히 놓았습니다.')] : []),
      ...(has((r) => r.way === 'walk') ? [u('걷는 거리는 문을 지나 같은 바닥의 가장 가까운 기구까지이고, 계단은 지나지 않습니다. 가구는 피하지 않았습니다.')] : []),
      ...(has((r) => r.reach === undefined) ? [u('닿는 값을 넣지 않은 규칙은 덮이지 않은 데를 보지 않았습니다.')] : []),
      ...(lack.length ? [`${u('걸린 기구가 없는 규칙:')} ${lack.join(' / ')}`] : []),
      ...(away.length ? [`${u('걸린 방이 없는 규칙:')} ${away.join(' / ')}`] : []),
      ...(c.loose ? [u(`방을 모르는 기구 ${fmtCount(c.loose)}개는 어느 방도 덮지 않는 것으로 보았습니다. 방 밖 ${fmtCount(loose('out'))}개, 천장 속 ${fmtCount(loose('hidden'))}개, 벽 속 ${fmtCount(loose('wall'))}개입니다.`)] : []),
      ...(found.runs ? [u(`이름은 맞지만 관이나 벽이나 바닥이나 보라서 넣지 않은 것 ${fmtCount(found.runs)}개`)] : []),
      ...(found.twins ? [u(`같은 자리에 두 번 적혀 한 번만 본 것 ${fmtCount(found.twins)}개`)] : []),
      ...(found.shapeless.length ? [`${u('형상이 없어 보지 못한 것:')} ${found.shapeless.join(', ')}`] : []),
      ...site.around.blind.map((b) => u(`${b.floor?.name ?? '-'}: 형상이 없는 벽이나 기둥 ${fmtCount(b.count)}개가 어디를 막는지 모릅니다.`)),
      ...(site.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.mute.join(' · ')}`] : []),
    ];
  }

  /** 두 판을 견줄 때: 규칙마다 · 결과마다의 방 */
  totals(): { key: string; name: string; text: string }[] {
    const u = uiText;
    return (this.found.set.rules ?? []).flatMap((r, i) => {
      const own = this.lines.filter((l) => l.rule === i);
      const open = own.reduce((s, l) => s + (l.open ?? 0), 0);
      return [
        ...ORDER.flatMap((s) => ((l) => (l.length ? [{ key: `${i} ${s}`, name: [r.what, this.state(l[0]!)].join(' · '), text: `${u(`방 ${fmtCount(l.length)}개`)}${s === 'fine' ? '' : `: ${l.map((x) => x.title).join(', ')}`}` }] : []))(own.filter((l) => l.state === s))),
        ...(open > 0 ? [{ key: `${i} open`, name: [r.what, u('덮이지 않은 데')].join(' · '), text: `${m2(open)} m²` }] : []),
      ];
    });
  }

  tables(): Table[] {
    const u = uiText;
    const m = ` (${this.measure})`;
    const { found: { set, eyes, counts }, lines } = this;
    const ranked = [...lines].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
    const gaps = lines.flatMap((l) => l.marks.map((mark, i) => ({ l, mark, g: l.gaps[i]! })));
    const offs = lines.flatMap((l) => l.offs.map((o) => ({ l, o })));
    const loose = eyes.flatMap((e, i) => (e.room < 0 ? [{ e, i }] : []));
    const all = (n: number): string => u(`모두 ${fmtCount(n)}개`);
    return [
      {
        mark: u('방마다의 닿는 범위'), count: all(ranked.length),
        heads: [u('방'), u('층'), u('무엇이'), u('기구의 수'), `${u('넓이')} (m²)`, `${u('하나가 맡는 넓이')} (m²)`, `${u('덮이지 않은 넓이')} (m²)`, u('결과'), u('비고')],
        rows: ranked.map((l) => [l.title, l.floor?.name ?? '', this.rule(l).what, fmtCount(l.own.length), l.room < 0 ? '-' : m2(l.area), l.own.length && l.room >= 0 ? m2(l.area / l.own.length) : '-', l.open === undefined ? '-' : m2(l.open), this.state(l), this.more(l).join(' · ')]),
      },
      ...(gaps.length ? [{
        mark: u('비는 데'), count: all(gaps.length),
        heads: [u('번호'), u('방'), u('층'), u('무엇이'), `${u('넓이')} (m²)`, u('가장 먼 점에서 기구까지') + m, u('가까운 기구'), u('까닭')],
        rows: gaps.map(({ l, mark, g }) => [mark, l.title, l.floor?.name ?? '', this.rule(l).what, m2(g.area), this.far(g), g.eye < 0 ? '-' : this.whom(g.eye), this.why(l, g)]),
      }] : []),
      ...(offs.length ? [{
        mark: u('벗어난 간격'), count: all(offs.length),
        heads: [u('방'), u('층'), u('무엇이'), u('어떻게'), u('잰 값') + m, u('넣은 값') + m, u('기구')],
        rows: offs.map(({ l, o }) => [l.title, l.floor?.name ?? '', this.rule(l).what, u(OFF_WORDS[o.kind]), o.d === undefined ? u('마주 보는 기구가 없음') : this.one(o.d), this.one(this.limit(l, o.kind)), o.eyes.map((i) => this.whom(i)).join(', ')]),
      }] : []),
      ...(loose.length ? [{
        mark: u('방을 모르는 기구'), count: all(loose.length),
        heads: [u('번호'), u('층'), u('까닭'), u('이름')],
        rows: loose.map(({ e, i }) => [this.nos[i]!, e.floor?.name ?? '', u(WHY_WORDS[e.why!]), e.name]),
      }] : []),
      {
        mark: u('넣은 규칙'), count: '',
        heads: [u('무엇이'), u('어느 방에'), u('닿는 법'), u('닿는 값') + m, u('서로의 사이') + m, u('벽까지') + m, `${u('하나가 맡는 넓이')} (m²)`, u('막는 것'), u('걸린 기구'), u('걸린 방')],
        rows: (set.rules ?? []).map((r, i) => [r.what, r.rooms || u('모든 방'), u(WAY_WORDS[r.way]), r.reach === undefined ? u('보지 않음') : this.one(r.reach), this.span(r.apart), this.span(r.wall), r.area === undefined ? u('보지 않음') : m2(r.area), this.block(r), counts[i]!.eyes ? fmtCount(counts[i]!.eyes) : u('없음'), counts[i]!.rooms ? fmtCount(counts[i]!.rooms) : u('없음')]),
      },
    ];
  }

  private get id(): ExpressId {
    return this.found.eyes[0]?.id ?? 0;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id } = this;
    const [first, ...rest] = this.tables().map((x) => tableCells([x], { id, layer: LAYER }, pen, room));
    const plans = (this.found.set.rules ?? []).flatMap((r, i) => {
      const own = this.lines.filter((l) => l.rule === i && l.room >= 0);
      const floors = [...new Map(own.map((l) => [l.floor?.key ?? '', l.floor])).values()];
      return floors.map((f) => ((list) => kindCell({ id, layer: LAYER, plate: (...at: Parameters<typeof plaque>) => plaque(...at), heads: [], lines: [], rows: [], mark: `${f?.name ?? uiText('층 없음')} · ${r.what}`, count: uiText(`방 ${fmtCount(list.length)}개`), art: this.plan(i, list, pen) }, pen))(own.filter((l) => (l.floor?.key ?? '') === (f?.key ?? ''))));
    });
    return [...first!, ...plans, ...rest.flat()];
  }
  /** 규칙 하나와 층 하나의 평면 */
  private plan(rule: number, own: readonly ReachLine[], pen: Lettering): KindCell['art'] {
    const { id, found } = this;
    const { eyes, stars, site: { lifted } } = found;
    const t = DIM * pen.size;
    const [x0, y0, x1, y1] = boxOf(own.flatMap((l) => boxOf(rimIn(lifted.rooms[l.room]!)) as number[]));
    const pad = 3 * t;
    const key = own[0]!.floor?.key ?? '';
    const walls = lifted.floors.filter((f) => (f.floor?.key ?? '') === key).flatMap((f) => f.walls);
    const seen = eyes.flatMap((e, i) => (e.rules.includes(rule) && (e.floor?.key ?? '') === key && e.at[0] > x0 - pad && e.at[0] < x1 + pad && e.at[1] > y0 - pad && e.at[1] < y1 + pad ? [i] : []));
    const { reach, way } = this.rule({ rule });
    const legend = [...(reach !== undefined && way !== 'walk' ? ['닿는 데의 테두리'] : []), ...(reach !== undefined ? ['덮이지 않은 데', '가장 먼 점'] : []), '벗어난 간격', '속이 빈 동그라미는 방을 모르는 기구'].map(uiText);
    return {
      wide: Math.max(x1 - x0 + 2 * pad, (3.4 + legend.reduce((m, s) => Math.max(m, pen.wide(s)), 0)) * t), high: y1 - y0 + 2 * pad, below: (1.8 + 1.7 * legend.length) * t, over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
        const frame: Box = [x0 + dx - pad, y0 + dy - pad, x1 + dx + pad, y1 + dy + pad];
        type Sign = NonNullable<PlanCut['signs']>[number];
        const wall: Sign = { id, layer: 'IfcWall', lines: walls.flatMap((w) => loopsIn(w.segs).flatMap((p) => clipped(p, dx, dy, frame))), texts: [] };
        const thin: Sign = { id, layer: LAYER, lines: [], texts: [] };
        const bold: Sign = { id, layer: LAYER, lines: [], texts: [], bold: true };
        const tags = new PlanTags(thin, frame, pen, t);
        const go = (l: readonly number[]): number[] => l.map((v, k) => v + (k % 2 ? dy : dx));
        const mark = (at: Readonly<P2>, r: number, open: boolean, to: PlanLine[]): void => {
          to.push({ points: Array.from({ length: 24 }, (_, k) => ((a) => [at[0] + r * Math.cos(a), at[1] + r * Math.sin(a)])((2 * Math.PI * k) / 24)).flat(), closed: true });
          if (!open) to.push({ points: [at[0] - r, at[1], at[0] + r, at[1]], closed: false }, { points: [at[0], at[1] - r, at[0], at[1] + r], closed: false });
        };
        const hatch = (loops: readonly number[][]): void => void (sheet.fills ??= []).push({ id, layer: LAYER, regions: [loops.map((l) => [...l])], mat: uiText('덮이지 않은 데'), look: { tone: 0.82, color: 10, strokes: strokesIn(loops, 1, 0.5 * t) } });
        for (const s of stars) {
          if (s.rule !== rule || !seen.includes(s.eye)) continue;
          const ring = go(s.ring.flat());
          const [bx0, by0, bx1, by1] = boxOf(ring);
          // 그림 칸을 넘는 것만 토막으로 자른다
          if (bx0 >= frame[0] && by0 >= frame[1] && bx1 <= frame[2] && by1 <= frame[3]) thin.lines.push({ points: ring, closed: true });
          else for (const line of clipped(ring, 0, 0, frame)) thin.lines.push(line);
        }
        for (const l of own) {
          for (const g of l.gaps) hatch(g.loops.map(go));
          for (const p of loopsIn(rimIn(lifted.rooms[l.room]!))) thin.lines.push({ points: go(p), closed: true });
        }
        const pairs = new Set<string>();
        for (const l of own) for (const o of l.offs) {
          const k = `${o.kind} ${o.eyes.join()} ${o.kind === 'far' ? o.line.join() : ''}`;
          if (pairs.has(k)) continue;
          pairs.add(k);
          const [ax, ay, bx, by] = go(o.line.flat()) as Box;
          bold.lines.push({ points: [ax, ay, bx, by], closed: false });
          // 두 기구를 이은 선 위에는 글을 놓지 않는다
          const n = o.kind === 'far' ? 0 : Math.ceil(Math.hypot(bx - ax, by - ay) / t);
          for (let i = 0; i <= n; i++) ((x, y) => tags.block([x - 0.1 * t, y - 0.1 * t, x + 0.1 * t, y + 0.1 * t]))(ax + ((bx - ax) * i) / (n || 1), ay + ((by - ay) * i) / (n || 1));
        }
        const r = 0.45 * t;
        const spots = new Map(seen.map((i) => [i, go(eyes[i]!.at) as P2]));
        for (const [i, at] of spots) {
          mark(at, r, eyes[i]!.room < 0, thin.lines);
          tags.block([at[0] - r, at[1] - r, at[0] + r, at[1] + r]);
        }
        const about = ([cx, cy]: Readonly<P2>, w: number, by: readonly number[]): P2[] => by.flatMap((d) => [[1, 1], [-1, 1], [1, -1], [-1, -1], [0, 1], [0, -1], [1, 0], [-1, 0]].map(([p, q]): P2 => [cx + p! * (r + w + d * t), cy + q! * (r + (0.6 + d) * t)]));
        // 비는 데의 번호부터 자리를 갖는다
        for (const l of own) l.marks.forEach((no, k) => {
          const g = l.gaps[k]!;
          const at = go(g.at) as P2;
          const x = 0.3 * t;
          thin.lines.push({ points: [at[0] - x, at[1] - x, at[0] + x, at[1] + x], closed: false }, { points: [at[0] - x, at[1] + x, at[0] + x, at[1] - x], closed: false });
          const half = (pen.wide(no) * t) / 2;
          // 조각의 속에 들면 거기, 들지 않는 작은 조각은 가장 먼 점의 곁
          if (!roomy(g.loops.map(go), half, 0.6 * t).some((s) => tags.put(no, s, [s], false))) tags.put(no, at, about(at, half, [0.3, 1, 2, 3.5]), true);
        });
        for (const [i, at] of spots) ((no) => tags.put(no, at, about(at, (pen.wide(no) * t) / 2, [0.1, 0.8, 1.8]), false))(this.nos[i]!);
        for (const l of own) {
          roomy(loopsIn(rimIn(lifted.rooms[l.room]!)).map(go), (pen.wide(l.title) * t) / 2, 0.6 * t).some((s) => tags.put(l.title, s, [s], false));
        }
        legend.forEach((text, i) => {
          const y = base - (1.1 + 1.7 * i) * t;
          const ring = [x, y - 0.5 * t, x + 2.2 * t, y - 0.5 * t, x + 2.2 * t, y + 0.5 * t, x, y + 0.5 * t];
          if (text === uiText('덮이지 않은 데')) hatch([ring]);
          else if (text === uiText('벗어난 간격')) bold.lines.push({ points: [x, y, x + 2.2 * t, y], closed: false });
          else if (text === uiText('가장 먼 점')) thin.lines.push(...[1, -1].map((s): PlanLine => ({ points: [x + 0.8 * t, y - 0.3 * s * t, x + 1.4 * t, y + 0.3 * s * t], closed: false })));
          else if (i === legend.length - 1) mark([x + 1.1 * t, y], r, true, thin.lines);
          else thin.lines.push({ points: [x, y, x + 2.2 * t, y], closed: false });
          thin.texts.push({ text, x: x + 3 * t + (pen.wide(text) * t) / 2, y, height: t, width: pen.wide(text) * t, left: true });
        });
        sheet.signs!.push(wall, thin, bold);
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
  /** CSV: 방마다 한 줄, 그 아래에 비는 데와 벗어난 것마다 한 줄, 끝에 방을 모르는 기구 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { toMetre: k } = this.unit;
    const unit = ` (${isFoot(k) ? 'ft' : this.unit.name})`;
    const len = (v: number | undefined): number | null => (v === undefined || !Number.isFinite(v) ? null : Number((v / k).toFixed(Math.max(0, coordDecimals(k)))));
    const size = (v: number | undefined): number | null => (v === undefined ? null : Number(v.toFixed(4)));
    const house = (f: JoineryFloor | null): [string, string] => [f?.house ?? '', !f ? '' : f.house && f.name.startsWith(`${f.house} · `) ? f.name.slice(f.house.length + 3) : f.name];
    const at = (p: Readonly<P2> | null, z?: number): (number | null)[] => (p ? [len(p[0] + this.shift[0]), len(p[1] + this.shift[1]), z === undefined ? null : len(z + this.shift[2])] : [null, null, null]);
    const { eyes, site: { lifted: { rooms } } } = this.found;
    return [
      [u('구분'), u('번호'), u('건물'), u('층'), u('방'), u('무엇이'), u('기구의 수'), `${u('넓이')} (m²)`, `${u('하나가 맡는 넓이')} (m²)`, `${u('덮이지 않은 넓이')} (m²)`, u('결과'), u('잰 값') + unit, u('넣은 값') + unit, u('기구'), u('비고'), `X${unit}`, `Y${unit}`, `Z${unit}`],
      ...this.lines.flatMap((l): (string | number | null)[][] => {
        const rule = this.rule(l);
        const head = [...house(l.floor), l.title, rule.what];
        const z = l.room < 0 ? undefined : rooms[l.room]!.base;
        const mid = l.room < 0 ? null : ((b): P2 => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2])(boxOf(rimIn(rooms[l.room]!)));
        return [
          [u('방'), null, ...head, l.own.length, l.room < 0 ? null : size(l.area), l.own.length && l.room >= 0 ? size(l.area / l.own.length) : null, size(l.open), this.state(l), null, len(rule.reach), l.own.map((i) => this.nos[i]).join(' '), this.more(l).join(' · '), ...at(mid, z)],
          ...l.marks.map((no, i): (string | number | null)[] => ((g) => [u('비는 데'), no, ...head, null, size(g.area), null, null, this.why(l, g), len(g.d), len(rule.reach), g.eye < 0 ? '' : this.whom(g.eye), '', ...at(g.at, z)])(l.gaps[i]!)),
          ...l.offs.map((o): (string | number | null)[] => [u('벗어난 간격'), null, ...head, null, null, null, null, u(OFF_WORDS[o.kind]), len(o.d), len(this.limit(l, o.kind)), o.eyes.map((i) => this.whom(i)).join(', '), o.d === undefined ? u('마주 보는 기구가 없음') : '', ...at([(o.line[0][0] + o.line[1][0]) / 2, (o.line[0][1] + o.line[1][1]) / 2], z)]),
        ];
      }),
      ...eyes.flatMap((e, i): (string | number | null)[][] => (e.room < 0 ? [[u('방을 모르는 기구'), this.nos[i]!, ...house(e.floor), '', '', null, null, null, null, u(WHY_WORDS[e.why!]), null, null, e.name, '', ...at(e.at, e.z)]] : [])),
    ];
  }

  /** 모형에서 볼 요소들: 방의 기구와 비는 데에 가까운 기구, 방을 두른 벽과 기둥과 문과 창 */
  near(l: ReachLine): ExpressId[] {
    const { eyes, site: { around, lifted: { rooms } } } = this.found;
    const own = [...new Set([...l.own, ...l.gaps.flatMap((g) => (g.eye < 0 ? [] : [g.eye])), ...l.offs.flatMap((o) => o.eyes)])].map((i) => eyes[i]!.id);
    if (l.room < 0) return [l.lost!.id];
    const { base } = rooms[l.room]!;
      const segs = rimIn(rooms[l.room]!);
    const [x0, y0, x1, y1] = boxOf(segs);
    const walls = around.at([x0 - 0.3, y0 - 0.3, base + 0.2, x1 + 0.3, y1 + 0.3, base + 2]).filter((t) => t.role === 'wall' || t.role === 'door' || t.role === 'window').map((t) => t.of);
    return [...new Set([...own, ...walls])];
  }
  /** 비는 데(빨강)와 방의 바닥(초록 — 비었다고 할 수 없으면 노랑)을 바닥에 깐 면으로 */
  sheets(lines: readonly ReachLine[]): Mesh3d[] {
    const { rooms } = this.found.site.lifted;
    // 규칙이 여럿이면 방의 바닥은 가장 나쁜 결과 하나로 칠한다: 겹쳐 깔면 색이 섞인다
    const worst = new Map<number, 0 | 1 | 2>();
    for (const l of lines) if (l.room >= 0) worst.set(l.room, Math.max(worst.get(l.room) ?? 0, l.state === 'none' ? 2 : l.state === 'math' || l.state === 'blind' ? 1 : 0) as 0 | 1 | 2);
    return [
      ...[...worst].flatMap(([i, bad]) => patchesOf(loopsIn(rimIn(rooms[i]!))).flatMap((p, k) => laid(p.loops, rooms[i]!.base + 0.01, `reach ${i} ${k}`, ([[0.12, 0.62, 0.3, 0.28], [0.92, 0.7, 0.1, 0.35], [0.86, 0.15, 0.12, 0.45]] as const)[bad] as unknown as Mesh3d['color']))),
      ...lines.flatMap((l, n) => (l.room < 0 || l.state === 'none' ? [] : l.gaps.flatMap((g, i) => laid(g.loops, rooms[l.room]!.base + 0.02 + 0.005 * (l.rule % 4), `gap ${n} ${i}`, [0.86, 0.15, 0.12, 0.6])))),
    ];
  }
  /** 닿는 데의 테두리와 벗어난 짝을 바닥 위의 선으로 */
  wires(lines: readonly ReachLine[]): Pick<LineSet3d, 'origin' | 'positions'> | null {
    const { eyes, stars, site: { lifted: { rooms } } } = this.found;
    const all: P3[] = [];
    const put = (a: Readonly<P2>, b: Readonly<P2>, z: number): void => void all.push([a[0], a[1], z], [b[0], b[1], z]);
    const drawn = new Set<string>();
    for (const l of lines) {
      if (l.room < 0) continue;
      const { base } = rooms[l.room]!;
      const segs = rimIn(rooms[l.room]!);
      for (const p of loopsIn(segs)) for (let i = 0; i < p.length; i += 2) put([p[i]!, p[i + 1]!], [p[(i + 2) % p.length]!, p[(i + 3) % p.length]!], base + 0.04);
      for (const s of stars) if (s.rule === l.rule && l.own.includes(s.eye) && !drawn.has(`${s.rule} ${s.eye}`)) (drawn.add(`${s.rule} ${s.eye}`), s.ring.forEach((a, i) => put(a, s.ring[(i + 1) % s.ring.length]!, base + 0.05)));
      for (const o of l.offs) put(o.line[0], o.line[1], base + 0.08);
      // 기구의 자리: 평면에서는 자른 높이 위의 기구가 보이지 않는다
      for (const i of new Set([...l.own, ...l.gaps.flatMap((g) => (g.eye < 0 ? [] : [g.eye]))])) ((p) => (put([p[0] - 0.15, p[1]], [p[0] + 0.15, p[1]], base + 0.08), put([p[0], p[1] - 0.15], [p[0], p[1] + 0.15], base + 0.08)))(eyes[i]!.at);
    }
    const [origin] = all;
    return origin ? { origin, positions: Float32Array.from(all.flatMap((p) => p.map((v, k) => v - origin[k]!))) } : null;
  }
  /** 이슈에 붙일 부재: 처음 연 파일의 것 */
  owner = (l: ReachLine): ExpressId => {
    const { eyes, site: { lifted: { rooms } } } = this.found;
    return [...l.own.map((i) => eyes[i]!.id), l.lost?.id ?? rooms[l.room]!.room.id].find((id) => !fileOf(id)) ?? 0;
  };
  /** 줄의 상자(장면 m): 비는 데나 벗어난 것이 있으면 그것들, 없으면 방 */
  bounds(l: ReachLine): number[] | null {
    if (l.room < 0) return null;
    const own = this.found.site.lifted.rooms[l.room]!;
    const { base } = own;
    const segs = rimIn(own);
    const spots = l.state === 'none' ? [] : [...l.gaps.flatMap((g) => g.loops.flat()), ...l.offs.flatMap((o) => o.line.flat())];
    const [x0, y0, x1, y1] = boxOf(spots.length ? spots : boxOf(segs));
    return [x0, y0, base, x1, y1, base + 2.4];
  }
  loose(): { eye: ReachEye; no: string; why: string }[] {
    return this.found.eyes.flatMap((eye, i) => (eye.room < 0 ? [{ eye, no: this.nos[i]!, why: uiText(WHY_WORDS[eye.why!]) }] : []));
  }
}
/** 글(반폭 w, 반높이 h)이 도형의 속에 온전히 드는 자리들. 상자의 가운데에 가까운 것부터 */
export function roomy(loops: readonly (readonly number[])[], w: number, h: number): P2[] {
  const cover = new Cover(loops.flatMap((l) => segsOf(l)));
  const [x0, y0, x1, y1] = boxOf(loops.flat());
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const out: P2[] = [];
  for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) {
    const p: P2 = [x0 + ((x1 - x0) * i) / 12, y0 + ((y1 - y0) * j) / 12];
    if ([[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1]].every(([a, b]) => cover.has(p[0] + a! * w, p[1] + b! * h))) out.push(p);
  }
  return out.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy)).slice(0, 24);
}
/** 고리들(바깥과 구멍)을 z에 깐 면 */
export function laid(loops: readonly (readonly number[])[], z: number, id: string, color: Mesh3d['color']): Mesh3d[] {
  const [first, ...holes] = loops;
  if (!first) return [];
  const flat = loops.flat();
  let n = first.length / 2;
  const at = holes.map((h) => ((k) => ((n += h.length / 2), k))(n));
  const T = earcut([...flat], at);
  const origin: P3 = [flat[0]!, flat[1]!, z];
  return T.length ? [{ id, color, origin, positions: Float32Array.from(T.flatMap((k) => [flat[k * 2]! - origin[0], flat[k * 2 + 1]! - origin[1], 0])), triangleEdges: false }] : [];
}
