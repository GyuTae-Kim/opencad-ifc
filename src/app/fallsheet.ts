/**
 * 떨어질 수 있는 가장자리의 표와 그림(115차, 순수 — DOM 없음): 막히지 않은 가장자리마다의 줄, 층마다의 합, 층마다의 평면. 모으는 것은 falljobs.ts, 셈은 fallgauge.ts, 넣은 값은 fallbook.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells.
 *
 * - 번호는 낮은 층부터, 많이 떨어지는 것부터 F1. 떨어지는 높이를 모르는 것은 그 층의 끝이다
 * - 평면: 바닥의 둘레와 벽과 난간, 막히지 않은 가장자리의 굵은 선과 떨어지는 쪽의 짧은 금, 그 곁의 번호와 떨어지는 높이
 * - 길이는 위에서 본 것이고, 길이와 높이는 파일의 길이 단위로 적는다. 넣은 값과 견줄 뿐이고, 규정에 맞는지와 안전한지는 말하지 않는다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { coordDecimals } from './dxf';
import { type FallKind, type FallRun, BODY } from './fallgauge';
import { closedPanes, fallPlans, type FallPlan, type FallsFound, type SashAt } from './falljobs';
import { REACH } from './fallbook';
import { isFoot, sayer, type Say } from './footinch';
import { fmtCount } from './format';
import type { JoineryFloor } from './joinery';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { loopsIn } from './planarea';
import type { Paced, PlanCut, PlanLine } from './plancut';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { boxOf } from './shelf';
import { tableCells, type Table } from './thermsheet';

const LAYER = 'IfcRailing';
export const FALL_WORDS: Readonly<Record<FallKind, string>> = { open: '막은 것이 없음', door: '문 밖에 바닥이 없음', window: '창의 밑벽이 낮음', low: '막은 것이 낮음', gap: '막은 것의 구멍이 큼' };
const ORDER: readonly FallKind[] = ['open', 'door', 'low', 'gap', 'window'];

export interface FallLine {
  no: string;
  run: FallRun;
  floor: JoineryFloor | null;
}

export class FallBoard {
  readonly lines: FallLine[];
  readonly counts: { runs: number; long: number; deepest: number; blind: number; kinds: Record<FallKind, number> };
  readonly plans: FallPlan[];
  readonly say: Say;
  private readonly unit: { name: string; toMetre: number };
  /** 가장자리(solved.runs의 차례)마다의 줄 */
  private readonly of = new Map<number, FallLine>();
  constructor(readonly found: FallsFound, unit: ModelIndexData['lengthUnit']) {
    const k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1;
    this.unit = { name: unit.name, toMetre: k };
    const words = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (row, total) => words(row.map((v) => v / k), total === undefined ? total : total / k);
    const runs = found.solved?.runs ?? [];
    this.plans = fallPlans(found);
    const deep = (r: FallRun): number => r.drop?.[1] ?? -1;
    this.lines = this.plans.flatMap((p) => [...p.runs].sort((a, b) => deep(runs[b]!) - deep(runs[a]!) || ORDER.indexOf(runs[a]!.kind) - ORDER.indexOf(runs[b]!.kind) || runs[b]!.long - runs[a]!.long).map((i) => ({ i, floor: p.floor }))).map(({ i, floor }, n) => ((line: FallLine) => (this.of.set(i, line), line))({ no: `F${n + 1}`, run: runs[i]!, floor }));
    const kinds = { open: 0, door: 0, window: 0, low: 0, gap: 0 };
    for (const r of runs) kinds[r.kind]++;
    this.counts = { runs: runs.length, long: runs.reduce((s, r) => s + r.long, 0), deepest: runs.reduce((m, r) => Math.max(m, deep(r)), 0), blind: runs.filter((r) => !r.drop).length, kinds };
  }
  one(v: number): string {
    return this.say([v])[0]!;
  }
  /** 단위를 붙인 길이(피트-인치의 글에는 단위가 들어 있다) */
  long(v: number): string {
    return isFoot(this.unit.toMetre) ? this.one(v) : `${this.one(v)} ${this.unit.name}`;
  }
  private get measure(): string {
    return isFoot(this.unit.toMetre) ? 'ft-in' : this.unit.name;
  }
  /** 있어야 하는 높이보다 밑이 낮은 창짝들(119차) */
  private sashes({ lines, need }: FallRun, id: ExpressId): SashAt[] {
    const top = lines[0]![0]![2] + need - 1e-3;
    return (this.found.site.sashes.get(id) ?? []).filter((s) => s.lo < top);
  }
  /** 열리는 데: 다 열었을 때 가장 크게 비는 것의 폭과 높이(모르면 null)와, 가장 낮은 밑의 높이. 여는 창짝을 모르는 창이면 없다 */
  vent(run: FallRun): { wide: number | null; high: number | null; from: number } | null {
    const all = run.kind === 'window' ? (run.panes ?? []).flatMap((id) => this.sashes(run, id)).filter((s) => s.kind === 'turn' || s.kind === 'slide') : [];
    if (!all.length) return null;
    const size = (s: SashAt): number => (s.wide === null || s.high === null ? Infinity : Math.min(s.wide, s.high));
    const { wide, high } = all.reduce((m, s) => (size(s) > size(m) ? s : m));
    return { wide, high, from: Math.max(0, all.reduce((m, s) => Math.min(m, s.lo), Infinity) - run.lines[0]![0]![2]) };
  }
  private ventSize(v: { wide: number | null; high: number | null }): string {
    return [v.wide, v.high].map((x) => (x === null ? '?' : this.one(x))).join('×');
  }
  kind(run: FallRun): string {
    const { kind, panes } = run;
    if (kind !== 'window') return uiText(FALL_WORDS[kind]);
    // 걸친 창 가운데 하나라도 열리면 여는 창이다(116차). 창짝의 자리를 알면 낮은 데의 것만 본다(119차)
    const all = (panes ?? []).map((id) => (this.found.site.sashes.has(id) ? ((l) => (l.some((s) => s.kind === 'turn' || s.kind === 'slide') ? true : l.some((s) => s.kind === 'none') ? undefined : false))(this.sashes(run, id)) : this.found.site.opens.get(id)));
    return `${uiText(FALL_WORDS.window)} (${uiText(all.includes(true) ? '여는 창' : all.length && all.every((v) => v === false) ? '고정창' : '여는지 모름')})`;
  }
  /** 가장 작은 것과 큰 것. 1 mm 안에서 같으면 하나로 */
  private span([lo, hi]: readonly [number, number]): string {
    return hi - lo < 1.5e-3 ? this.one(hi) : `${this.one(lo)} ~ ${this.one(hi)}`;
  }
  drop({ drop }: FallRun): string {
    return drop ? this.span(drop) : '?';
  }
  room({ room }: FallRun): string {
    const f = room === undefined ? undefined : this.found.site.roomOf.get(room);
    return f ? [f.number, f.name === f.number ? '' : f.name].filter(Boolean).join(' ') : '';
  }
  /** 막은 것이나 문이나 창 */
  by({ by }: FallRun): string {
    return by === undefined ? '' : this.found.site.whom(by).name;
  }
  /** 어느 바닥이나 계단의 가장자리인지 */
  base({ base }: FallRun): string {
    return this.found.site.whom(base).name;
  }
  /** 막은 높이와 모자라는 높이 */
  private guard({ kind, guard, need }: FallRun): [string, string] {
    return kind === 'gap' ? [this.span(guard), ''] : kind === 'open' || kind === 'door' ? ['', this.one(need)] : [this.span(guard), this.one(need - guard[0])];
  }
  /** 「길이 5,800 mm · 떨어지는 높이 3,000 mm · 막은 높이 900 mm」 */
  told(r: FallRun): string {
    const [high] = this.guard(r);
    const unit = isFoot(this.unit.toMetre) ? '' : ` ${this.unit.name}`;
    return [`${uiText('길이')} ${this.long(r.long)}`, `${uiText('떨어지는 높이')} ${this.drop(r)}${r.drop ? unit : ''}`, ...(high ? [`${uiText('막은 높이')} ${high}${unit}`] : []), ...(r.hole === undefined ? [] : [`${uiText('가장 큰 구멍')} ${this.long(r.hole)}`]), ...((v) => (v ? [`${uiText('열리는 폭 × 높이')} ${this.ventSize(v)}${unit}`, `${uiText('열리는 데의 밑')} ${this.one(v.from)}${unit}`] : []))(this.vent(r))].join(' · ');
  }

  notes(): string[] {
    const u = uiText;
    const { set, site, solved } = this.found;
    const { counts: c } = this;
    return [
      `${u('이보다 많이 떨어지는 가장자리만 적었습니다:')} ${this.long(set.drop ?? 0)} · ${u('막는 것의 높이')} ${this.long(set.high ?? 0)}${set.stair === undefined ? '' : ` · ${u('계단과 경사로의 옆')} ${this.long(set.stair)}`} · ${u('사용자가 넣은 값이고, 앱은 어느 규정에 맞는지와 안전한지를 말하지 않습니다.')}`,
      `${u('가장자리에서 바깥으로 이 거리 안에 바닥이 있으면 이어진 것으로 보았습니다:')} ${this.long(set.reach ?? REACH)}`,
      u('막은 것의 높이는 가장자리 바닥의 맨 위에서 쟀고, 계단의 옆에서는 디딤판의 앞 끝을 이은 선에서 쟀습니다. 문과 가구와 설비는 막은 것으로 보지 않았습니다.'),
      set.ball === undefined ? `${u('막은 것의 구멍은 지름이 이보다 큰 것만 적었습니다. 공의 지름을 넣으면 살 사이와 밑의 틈도 봅니다:')} ${this.long(BODY)}` : `${u('지나가면 안 되는 공의 지름:')} ${this.long(set.ball)}`,
      ...(c.blind ? [u('「?」는 아래에 그려진 것이 없어 떨어지는 높이를 모르는 데입니다. 땅의 높이를 넣으면 거기까지로 셈합니다.')] : []),
      ...(site.blind.length ? [`${u('형상이 없어 어디에 있는지 모르는 난간이 있는 층:')} ${site.blind.map((b) => `${b.floor?.name ?? '-'} (${fmtCount(b.count)})`).join(' · ')}`] : []),
      ...(set.fixed ? [u('열리지 않는 창(고정창)은 막은 것으로 보았습니다. 여는 방식이 적히지 않은 창은 그대로 적었습니다.')] : []),
      ...(set.fixed && closedPanes(site, set).length ? [u('여는 창에서도 붙박이 창짝과, 다 열어도 넣은 공이 지나가지 않는 창짝은 막은 것으로 보았습니다.')] : []),
      ...(this.lines.some(({ run }) => this.vent(run)) ? [u('열리는 폭과 높이는 창짝을 다 열었을 때 비는 크기입니다. 덜 열리게 묶는 장치와 젖히는 각도는 파일에 없어 보지 않았고, 창틀과 창짝의 두께는 빼지 않았습니다.')] : []),
      ...(site.guessed ? [u(`이름으로 알아본 난간 ${fmtCount(site.guessed)}개`)] : []),
      ...(solved && solved.outside > 0.01 ? [`${u(set.all ? '난간의 바깥에 남은 턱이라 넣지 않은 가장자리의 길이:' : '들어가는 문이나 계단이나 방을 찾지 못한 데와 난간의 바깥에 남은 턱이라 넣지 않은 가장자리의 길이:')} ${this.long(solved.outside)}`] : []),
      ...(solved?.lifts ? [u(`승강로로 난 문 ${fmtCount(solved.lifts)}개는 넣지 않았습니다.`)] : []),
      ...(solved?.odd ? [u(`형상을 셈하지 못해 막혔는지 모르는 가장자리 ${fmtCount(solved.odd)}곳`)] : []),
      ...(site.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.mute.join(' · ')}`] : []),
    ];
  }

  /** 두 판을 견줄 때: 층과 갈래마다 */
  totals(): { key: string; name: string; text: string }[] {
    return this.plans.flatMap((p) => ORDER.flatMap((kind) => {
      const own = p.runs.map((i) => this.found.solved!.runs[i]!).filter((r) => r.kind === kind);
      if (!own.length) return [];
      const deep = own.reduce((m, r) => Math.max(m, r.drop?.[1] ?? 0), 0);
      return [{ key: `${p.floor?.name ?? ''} ${kind}`, name: [p.floor?.name ?? '', uiText(FALL_WORDS[kind])].filter(Boolean).join(' · '), text: [uiText(`${fmtCount(own.length)}곳`), this.long(own.reduce((s, r) => s + r.long, 0)), ...(deep ? [`${uiText('떨어지는 높이')} ${this.long(deep)}`] : [])].join(', ') }];
    }));
  }

  tables(): Table[] {
    const u = uiText;
    const m = ` (${this.measure})`;
    const vents = this.lines.map(({ run }) => this.vent(run));
    // 여는 창이 있을 때만 두 칸을 더 둔다
    const more = vents.some((v) => v);
    return [
      {
        mark: u('막히지 않은 가장자리'), count: u(`모두 ${fmtCount(this.lines.length)}개`),
        heads: [u('번호'), u('층'), u('무엇'), u('길이') + m, u('떨어지는 높이') + m, u('막은 높이') + m, u('모자라는 높이') + m, u('가장 큰 구멍') + m, ...(more ? [u('열리는 폭 × 높이') + m, u('열리는 데의 밑') + m] : []), u('막은 것'), u('방'), u('바닥이나 계단')],
        rows: this.lines.map(({ no, run: r, floor }, i) => ((g) => [no, floor?.name ?? '', this.kind(r), this.one(r.long), this.drop(r), g[0], g[1], r.hole === undefined ? '' : this.one(r.hole), ...(more ? ((v) => (v ? [this.ventSize(v), this.one(v.from)] : ['', '']))(vents[i]) : []), this.by(r), this.room(r), this.base(r)])(this.guard(r))),
      },
      {
        mark: u('층마다의 합'), count: '',
        heads: [u('층'), u('무엇'), u('개수'), u('길이') + m, u('가장 많이 떨어지는 높이') + m],
        rows: this.plans.flatMap((p) => ORDER.flatMap((kind) => ((own) => (own.length ? [[p.floor?.name ?? '', u(FALL_WORDS[kind]), fmtCount(own.length), this.one(own.reduce((s, r) => s + r.long, 0)), own.some((r) => r.drop) ? this.one(own.reduce((x, r) => Math.max(x, r.drop?.[1] ?? 0), 0)) : '?']] : []))(p.runs.map((i) => this.found.solved!.runs[i]!).filter((r) => r.kind === kind)))),
      },
    ];
  }

  private get id(): ExpressId {
    return this.found.site.world.tops[this.lines[0]!.run.top]!.id;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id } = this;
    const [first, ...rest] = this.tables().map((x) => tableCells([x], { id, layer: LAYER }, pen, room));
    const plans = this.plans.map((p) => kindCell({ id, layer: LAYER, plate: (...at) => plaque(...at), heads: [], lines: [], rows: [], mark: p.floor?.name ?? '-', count: uiText(`${fmtCount(p.runs.length)}곳`), art: this.art(p, pen) }, pen));
    return [...first!, ...plans, ...rest.flat()];
  }
  /** 한 층의 평면 */
  private art(p: FallPlan, pen: Lettering): KindCell['art'] {
    const t = DIM * pen.size;
    const lines = p.runs.map((i) => this.of.get(i)!);
    const [x0, y0, x1, y1] = [...p.rims, ...lines.flatMap(({ run }) => run.lines.map((l) => l.flatMap(([x, y]) => [x, y])))].filter((s) => s.length).map((s) => boxOf(s)).reduce((m, b) => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    const pad = 4 * t;
    const legend = [uiText('막히지 않은 가장자리(짧은 금이 떨어지는 쪽)'), `F1 ${this.one(3)}`, uiText('번호와 떨어지는 높이')] as const;
    const lead = pen.wide(legend[1]);
    return {
      wide: Math.max((3.4 + pen.wide(legend[0])) * t, (lead + 1.4 + pen.wide(legend[2])) * t, x1 - x0 + 2 * pad), high: y1 - y0 + 2 * pad, below: 3.7 * t, over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
        const go = (q: readonly number[]): number[] => q.map((v, i) => v + (i % 2 ? dy : dx));
        const rings = (s: readonly number[]): PlanLine[] => loopsIn(s).map((l) => ({ points: go(l), closed: true }));
        const { id } = this;
        type Sign = NonNullable<PlanCut['signs']>[number];
        const wall: Sign = { id, layer: 'IfcWall', lines: p.stands.filter((s) => !s.rail).flatMap((s) => rings(s.segs)), texts: [] };
        const bold: Sign = { id, layer: LAYER, lines: [], texts: [], bold: true };
        const sign: Sign = { id, layer: LAYER, lines: p.stands.filter((s) => s.rail).flatMap((s) => rings(s.segs)), texts: [] };
        (sheet.beyond ??= []).push({ id, layer: 'IfcSlab', lines: p.rims.flatMap(rings) });
        const taken: [number, number, number, number][] = [];
        /** 굵은 선과 떨어지는 쪽의 짧은 금. 가장자리는 바닥이 왼쪽에 있다 */
        const mark = (q: readonly number[]): void => {
          bold.lines.push({ points: [...q], closed: false });
          for (let i = 0; i + 3 < q.length; i += 2) {
            const [ax, ay, bx, by] = [q[i]!, q[i + 1]!, q[i + 2]!, q[i + 3]!];
            const l = Math.hypot(bx - ax, by - ay);
            if (l < 1e-6) continue;
            const [ux, uy] = [(bx - ax) / l, (by - ay) / l];
            const n = Math.max(1, Math.round(l / (0.9 * t)));
            for (let k = 0; k < n; k++) ((s) => sign.lines.push({ points: [ax + ux * s, ay + uy * s, ax + ux * s + uy * 0.6 * t, ay + uy * s - ux * 0.6 * t], closed: false }))(((k + 0.5) * l) / n);
          }
        };
        for (const { run } of lines) for (const l of run.lines) mark(go(l.flatMap(([a, b]) => [a, b])));
        for (const { no, run } of lines) {
          const label = `${no} ${this.drop(run)}`;
          const [w, h] = [pen.wide(label) * t, 1.2 * t];
          // 가장 긴 토막의 가운데에서 떨어지는 쪽, 안쪽, 더 먼 데의 차례로 빈 데를
          const parts = run.lines.flatMap((l) => l.slice(1).map((b, i) => ({ a: l[i]!, b }))).sort((p1, p2) => Math.hypot(p2.b[0] - p2.a[0], p2.b[1] - p2.a[1]) - Math.hypot(p1.b[0] - p1.a[0], p1.b[1] - p1.a[1]));
          const { a, b } = parts[0]!;
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          const [nx, ny] = [(b[1] - a[1]) / l, (a[0] - b[0]) / l];
          const spots = [1, -1].flatMap((side) => [1.1, 2.5].flatMap((far) => [0.5, 0.3, 0.7].map((s): [number, number] => {
            const off = side * (far * t + (Math.abs(nx) * w + Math.abs(ny) * h) / 2);
            return [a[0] + (b[0] - a[0]) * s + nx * off + dx, a[1] + (b[1] - a[1]) * s + ny * off + dy];
          })));
          const clear = ([cx, cy]: [number, number]): boolean => taken.every((o) => o[0] >= cx + w / 2 || o[2] <= cx - w / 2 || o[1] >= cy + h / 2 || o[3] <= cy - h / 2);
          const inside = ([cx, cy]: [number, number]): boolean => cx - w / 2 > x0 + dx - pad && cx + w / 2 < x1 + dx + pad && cy - h / 2 > base && cy + h / 2 < y1 + dy + pad;
          const spot = spots.find((s) => clear(s) && inside(s)) ?? spots.find(inside);
          if (!spot) continue;
          taken.push([spot[0] - w / 2, spot[1] - h / 2, spot[0] + w / 2, spot[1] + h / 2]);
          sign.texts.push({ text: label, x: spot[0], y: spot[1], height: t, width: w });
        }
        mark([x, base - 1.1 * t, x + 2.2 * t, base - 1.1 * t]);
        const say = (text: string, left: number, y: number): void => void sign.texts.push({ text, x: left + (pen.wide(text) * t) / 2, y, height: t, width: pen.wide(text) * t, left: true });
        say(legend[0], x + 3 * t, base - 1.1 * t);
        say(legend[1], x, base - 2.8 * t);
        say(legend[2], x + (lead + 1) * t, base - 2.8 * t);
        sheet.signs!.push(wall, bold, sign);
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
  /** CSV: 가장자리마다 한 줄. 자리는 가장 긴 선의 가운데 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { toMetre: k } = this.unit;
    const unit = ` (${isFoot(k) ? 'ft' : this.unit.name})`;
    const len = (v: number | undefined): number | null => (v === undefined ? null : Number((v / k).toFixed(Math.max(0, coordDecimals(k)))));
    const house = (f: JoineryFloor | null): [string, string] => [f?.house ?? '', !f ? '' : f.house && f.name.startsWith(`${f.house} · `) ? f.name.slice(f.house.length + 3) : f.name];
    return [
      [u('번호'), u('건물'), u('층'), u('방'), u('바닥이나 계단'), u('무엇'), u('길이') + unit, u('가장 적게 떨어지는 높이') + unit, u('가장 많이 떨어지는 높이') + unit, u('막은 것'), u('막은 높이') + unit, u('있어야 하는 높이') + unit, u('모자라는 높이') + unit, u('가장 큰 구멍') + unit, `X${unit}`, `Y${unit}`, `Z${unit}`, u('열리는 폭') + unit, u('열리는 높이') + unit, u('열리는 데의 밑') + unit],
      ...this.lines.map(({ no, run: r, floor }) => {
        const [x, y, z] = middleOf(r);
        const v = this.vent(r);
        return [no, ...house(floor), this.room(r), this.base(r), this.kind(r), len(r.long), len(r.drop?.[0]), len(r.drop?.[1]), this.by(r), len(r.guard[0]), len(r.need), r.kind === 'gap' ? null : len(Math.max(0, r.need - r.guard[0])), len(r.hole), len(x + this.shift[0]), len(y + this.shift[1]), len(z + this.shift[2]), len(v?.wide ?? undefined), len(v?.high ?? undefined), len(v?.from)];
      }),
    ];
  }
  /** 장면 좌표에 더하면 파일의 좌표(m)가 되는 것 */
  shift: readonly [number, number, number] = [0, 0, 0];
}
/** 가장 긴 토막의 가운데 */
export function middleOf({ lines }: FallRun): [number, number, number] {
  const parts = lines.flatMap((l) => l.slice(1).map((b, i) => [l[i]!, b] as const));
  const [a, b] = parts.reduce((m, q) => (Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) > Math.hypot(m[1][0] - m[0][0], m[1][1] - m[0][1]) + 1e-6 ? q : m));
  return [0, 1, 2].map((k) => (a[k]! + b[k]!) / 2) as [number, number, number];
}
