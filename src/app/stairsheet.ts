/**
 * 계단 상세도(92차, 순수 — DOM 없음): 계단이나 경사로마다 한 칸에 층마다의 평면과, 오르는 길을 편 단면과, 오름 · 참마다의 표를 놓는다. 재는 것은 stairjobs.ts · stairgauge.ts, 칸은 kindcell.ts, 칸을 늘어놓는 것은 joinerysheet.ts layCells, DXF는 dxf.ts, CSV는 csv.ts.
 *
 * - 평면: 위에서 본 디딤판과 참, 곁의 벽과 기둥, 가운데를 따라 오르는 화살표, 단의 번호. 절단 높이에서 끊지 않고 그 층에서 오르는 단을 다 보인다. 여러 층을 지나는 계단은 층마다, 한 바퀴 넘게 도는 나선은 겹치기 앞에서 나눈다.
 *   도면의 축과 45° 안으로 비뚤어진 계단은 첫 오름이 축과 나란하게 돌려 놓는다
 * - 편 단면: 가운데를 따라 세운 평면에서 자른 것을 한 줄로 편다. 가로는 길을 따라 잰 길이라 꺾인 참에서도 이어진다. 앞 끝을 이은 선은 파선, 머리 위가 가장 낮은 데에는 그 높이를 세로로 적는다
 * - 단의 번호는 그 면까지 오른 단의 수다. 자리가 좁으면 몇 개마다 하나씩 적는다
 * - 「9 × 166.67 = 1500」처럼 곱한 값이 적힌 전체와 맞는 자리까지 적는다. 단마다 높이나 너비가 다르면 곱하지 않고 가장 작은 것과 큰 것을 적는다
 * - 결정(2026-12-26): 좋고 나쁨은 앱이 정하지 않는다. 사용자가 넣은 한계(stairlimits.ts)를 벗어난 것만 말한다
 */
import type { ExpressId, ModelIndexData, StairSaid } from '../contracts';
import { chainsOf, DIM, type Chains } from './chains';
import { coordDecimals } from './dxf';
import { isFoot, lengthNumber, sayer } from './footinch';
import { fmtCount } from './format';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import type { Paced, PlanCut, PlanLine } from './plancut';
import { arrow } from './planmarks';
import { widthOf, type Lettering, type TextLine } from './roomtext';
import { uiText } from './screen';
import { boxOf, touching, type Box } from './shelf';
import { PAST, type StairKind, type StairRun, type StairWhy } from './stairgauge';
import type { StairIn, StairsFound } from './stairjobs';
import { pastOf, type Limit, type Limits, type Past } from './stairlimits';

type P2 = [number, number];
/** DXF에 적는 글자: 1:50에서 2.5 mm */
export const STAIR_PEN: Lettering = { size: 0.5, wide: widthOf };
const KIND: Readonly<Record<StairKind, string>> = { straight: '곧은 계단', turned: '꺾인 계단', back: '되돌아 오르는 계단', winding: '돌음계단', ramp: '경사로' };
const WHY: Readonly<Record<StairWhy, string>> = {
  bare: '형상이 없어 재지 못함',
  flat: '위를 보는 평평한 면이 없어 단을 읽지 못함',
  apart: '디딤면이 서로 이어지지 않아 오르는 길을 찾지 못함',
  curved: '굽은 경사로는 재지 않음',
};
const SAID: Readonly<Record<keyof StairSaid, string>> = { risers: '단의 수', treads: '디딤판의 수', rise: '단 높이', going: '단 너비', head: '머리 위 높이' };
export const LIMIT_NAMES: Readonly<Record<Limit, string>> = { rise: '단 높이 최대', going: '단 너비 최소', wide: '폭 최소', head: '머리 위 높이 최소', drop: '참 사이의 높이 최대' };
/** 단 높이가 고르지 않다고 말하는 차이(m) */
const EVEN = 1.5e-3;

/** 센 것 */
export interface StairCounts {
  stairs: number;
  ramps: number;
  /** 재지 못한 것, 단 높이가 고르지 않은 것, 적힌 값이 다른 것, 한계를 벗어난 것, 머리 위가 막힌 것, 바닥을 찾지 못한 것 */
  failed: number;
  uneven: number;
  differs: number;
  past: number;
  shut: number;
  loose: number;
}
/** 길 하나의 칸 */
interface Line {
  s: StairIn;
  run: StairRun | null;
  /** 갈래가 여럿이면 몇째인지 */
  part: string;
  past: Past[];
}
const span = (l: readonly number[]): [number, number] => l.reduce<[number, number]>(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [Infinity, -Infinity]);

/** 계단 상세도 한 벌. names는 요소의 이름, files는 함께 센 겹친 파일들의 이름 */
export class StairBoard {
  readonly counts: StairCounts;
  private readonly k: number;
  private readonly digits: number;
  private readonly say: (m: number) => string;
  private readonly lines: Line[];
  constructor(
    private readonly found: StairsFound,
    private readonly unit: Pick<ModelIndexData['lengthUnit'], 'name' | 'toMetre'>,
    private readonly limits: Limits = {},
    private readonly nameOf: (id: ExpressId) => string = () => '',
    private readonly files: readonly string[] = [],
  ) {
    const k = (this.k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1);
    this.digits = Math.max(0, coordDecimals(k) - 1);
    const say = sayer(k, this.digits);
    this.say = (m) => say([m / k])[0]!;
    this.lines = found.stairs.flatMap((s): Line[] => (s.gauge.runs.length ? s.gauge.runs.map((run, i, all) => ({ s, run, part: all.length > 1 ? ` (${i + 1}/${all.length})` : '', past: pastOf(run, limits) })) : [{ s, run: null, part: '', past: [] }]));
    const c: StairCounts = (this.counts = { stairs: 0, ramps: 0, failed: 0, uneven: 0, differs: 0, past: 0, shut: 0, loose: 0 });
    for (const s of found.stairs) {
      const own = this.lines.filter((l) => l.s === s);
      s.ramp ? c.ramps++ : c.stairs++;
      if (!s.gauge.runs.length) c.failed++;
      if (s.odd.length) c.differs++;
      if (own.some((l) => l.past.length)) c.past++;
      if (s.gauge.runs.some((r) => this.uneven(r))) c.uneven++;
      if (s.gauge.runs.some((r) => r.head?.clear === 0)) c.shut++;
      if (s.gauge.runs.some((r) => !r.ends[0] || !r.ends[1])) c.loose++;
    }
  }
  private uneven(run: StairRun): boolean {
    const [a, b] = span(run.kind === 'ramp' ? [] : run.rises.flatMap((v) => v ?? []));
    return b - a > EVEN;
  }
  /** 가장 작은 것과 큰 것. 적은 글이 같으면 하나 */
  private range(l: readonly [number, number] | null): string {
    if (!l) return '-';
    const [a, b] = l.map(this.say) as [string, string];
    return a === b || l[1] - l[0] <= 1e-3 ? this.say((l[0] + l[1]) / 2) : `${a} ~ ${b}`;
  }
  /** n × 하나 = 전체 */
  private product(n: number, l: readonly [number, number] | null, total: number): string {
    if (!n || !l) return this.say(total);
    if (l[1] - l[0] > EVEN) return `${n} × (${this.range(l)}) = ${this.say(total)}`;
    if (n === 1) return this.say(total);
    if (isFoot(this.k)) return `${n} × ${this.say(total / n)} = ${this.say(total)}`;
    const [one, all] = [total / n / this.k, Number((total / this.k).toFixed(this.digits))];
    for (let d = 0; d <= this.digits + 1; d++) if (Math.abs(Number(one.toFixed(d)) * n - all) < 0.5 * 10 ** -this.digits) return `${n} × ${Number(one.toFixed(d))} = ${all}`;
    return `${n} × ${this.say(total / n)} ≈ ${all}`;
  }
  private slope(v: number): string {
    return `1:${Number((1 / v).toFixed(1))} (${Number((v * 100).toFixed(1))}%)`;
  }
  /** 가장 낮은 머리 위 높이가 어디인지 */
  private headAt(run: StairRun): string {
    const { tread_, id } = run.head!;
    const what = this.nameOf(id);
    return `${uiText(run.treads[tread_]!.landing ? '참' : run.kind === 'ramp' ? '경사로' : `${tread_ + 1}번째 단`)}${what ? `, ${what}` : ''}`;
  }

  private rows({ s, run, past }: Line): string[] {
    const n = fmtCount;
    const u = uiText;
    if (!run) return [...(s.name ? [s.name] : []), u(WHY[s.gauge.why ?? 'apart'])];
    const [low, high] = span(run.rises.flatMap((v) => v ?? []));
    const winders = run.treads.filter((t) => t.inner !== undefined);
    const inner = winders.length ? span(winders.map((t) => Math.min(t.inner!, t.going))) : null;
    const [from, to] = run.ends;
    const known = run.rises.filter((v) => v !== null).length;
    const ends = [0, 1].map((i) => run.names[i as 0 | 1] || u(i ? '위 바닥' : '아래 바닥'));
    return [
      [...(s.name ? [s.name] : []), u(KIND[run.kind])].join(' · '),
      ...(from && to ? [`${ends[0]} → ${ends[1]}: ${u('높이')} ${this.say(to.z - from.z)}`] : []),
      ...(run.kind === 'ramp' ? [] : [u(`단 높이 ${known}개: ${this.range([low, high])}`) + (this.uneven(run) ? ` (${u(`가장 낮은 것은 ${run.rises.indexOf(low) + 1}번째, 가장 높은 것은 ${run.rises.indexOf(high) + 1}번째`)})` : '')]),
      ...(inner ? [u(`돌음단 ${n(winders.length)}개: 좁은 끝에서 0.3 m인 데의 단 너비 ${this.range(inner)}`)] : []),
      run.head ? (run.head.clear === 0 ? `${u('머리 위가 막힘:')} ${this.headAt(run)}` : `${u(`가장 낮은 머리 위 높이 ${this.say(run.head.clear)}`)} (${this.headAt(run)})${run.kind === 'ramp' || run.head.tread - run.head.clear < 1e-3 ? '' : ` · ${u(`디딤면에서 재면 ${this.say(run.head.tread)}`)}`}`) : u('머리 위에 아무것도 없음'),
      ...run.ends.flatMap((e, i) => (e ? (e.from === 'storey' ? [u(i ? '위 바닥판이 계단에 닿지 않아 층의 높이로 셈' : '아래 바닥판이 계단에 닿지 않아 층의 높이로 셈')] : []) : [u(i ? '위 바닥을 찾지 못해 마지막 단의 높이를 모름' : '아래 바닥을 찾지 못해 첫 단의 높이를 모름')])),
      ...s.odd.map((o) => `${o.part ? `${o.part}: ` : ''}${u(`파일에 적힌 ${u(SAID[o.key])} ${this.value(o.key, o.said)}, 형상은 ${this.value(o.key, o.is)}`)}`),
      ...past.map((p) => this.beyond(p)),
    ];
  }
  private value(key: keyof StairSaid, v: number): string {
    return key === 'risers' || key === 'treads' ? fmtCount(v) : this.say(v);
  }
  private beyond({ key, worst, count }: Past): string {
    return uiText(`한계를 벗어남(${uiText(LIMIT_NAMES[key])} ${this.say(this.limits[key]!)}): ${this.say(worst)}, ${fmtCount(count)}곳`);
  }

  private cells(pen: Lettering): Cell[] {
    const t = DIM * pen.size;
    const plate = (x: number, y: number, wide: number, tall: number): PlanLine => ((a, b) => ({ points: [x - a, y - b, x + a, y - b, x + a, y + b, x - a, y + b], closed: true }))(wide / 2 + tall * 0.6, tall * 0.85);
    return this.lines.map((l): Cell => {
      const { s, run, part } = l;
      const layer = s.ramp ? 'IfcRamp' : 'IfcStair';
      const heads = run ? this.heads(run) : [uiText('구간')];
      // 독일어의 긴 낱말이 가운데에서 꺾이지 않게
      const fold = heads.flatMap((x) => x.split(' ')).filter((w) => !/[\u1100-\uffdc]/.test(w)).reduce((m, w) => Math.max(m, pen.wide(w) * 1.02), 9);
      const cell = kindCell({ fold, id: s.id, layer, plate, mark: s.mark + part, count: s.floor?.name ?? '', rows: this.rows(l), heads, lines: run ? this.table(run) : [], art: run && this.art(s, run, pen, t) }, pen);
      return { ...cell, key: s.mark };
    });
  }
  private heads(run: StairRun): string[] {
    const u = uiText;
    return run.kind === 'ramp' ? [u('구간'), u('기울기'), u('길이'), u('폭'), u('오른 높이'), u('난간 왼쪽'), u('난간 오른쪽')] : [u('구간'), u('단의 수'), u('단 높이'), u('단 너비(참은 깊이)'), u('폭'), u('오른 높이'), u('난간 왼쪽'), u('난간 오른쪽')];
  }
  /** 오름과 참을 길의 차례대로, 끝에 합 */
  private table(run: StairRun): { words: string[]; line?: boolean }[] {
    const ramp = run.kind === 'ramp';
    const out: { words: string[]; line?: boolean }[] = [];
    run.flights.forEach((f, i) => {
      const count = run.rises.slice(f.first, f.last + 1).filter((v) => v !== null).length;
      const rails = f.rails.map((r) => this.range(r));
      out.push({ words: [uiText(`오름 ${i + 1}`), ...(ramp ? [f.slope === undefined ? '-' : this.slope(f.slope), this.say(f.run)] : [fmtCount(count), this.range(count ? [f.low, f.high] : null), this.range(f.goings)]), this.range(f.wides), this.say(f.total), ...rails] });
      const land = run.treads[f.last];
      if (land?.landing) out.push({ words: [uiText(`참 ${i + 1}`), ...(ramp ? ['-'] : ['-', '-']), this.say(land.going), this.say(land.wide), '-', '-', '-'] });
    });
    const all = run.flights.reduce((s, f) => s + f.total, 0);
    if (out.length > 1) out.push({ words: [uiText('합계'), ...(ramp ? ['-', this.say(run.stations.at(-1)!)] : [fmtCount(run.rises.filter((v) => v !== null).length), '-', '-']), '-', this.say(all), '-', '-'], line: true });
    return out;
  }

  /** 그림: 평면들과 편 단면 */
  private art(s: StairIn, run: StairRun, pen: Lettering, t: number): KindCell['art'] {
    const plans = run.parts.map((_, i) => this.plan(s, run, i, pen, t));
    const section = this.section(s, run, pen, t);
    const gap = 2.5 * t;
    const [pw, ph] = [plans.reduce((w, p) => w + p.w, 0) + (plans.length - 1) * gap, plans.reduce((m, p) => Math.max(m, p.h), 0)];
    // 나란히와 위아래 가운데 용지(1.4 : 1)에 덜 넓게 드는 쪽
    const size = (w: number, h: number): number => Math.max(w / 1.4, h);
    const beside = size(pw + gap + section.w, Math.max(ph, section.h)) <= size(Math.max(pw, section.w), ph + gap + section.h);
    const [wide, high] = beside ? [pw + gap + section.w, Math.max(ph, section.h)] : [Math.max(pw, section.w), ph + gap + section.h];
    return {
      wide,
      high,
      below: 0,
      over: 0,
      draw: (sheet, x, y, room) => {
        const left = x + (room - wide) / 2;
        let at = beside ? left : left + (wide - pw) / 2;
        const base = beside ? y + high - ph : y + section.h + gap;
        for (const p of plans) {
          p.draw(sheet, at, base + ph - p.h);
          at += p.w + gap;
        }
        section.draw(sheet, beside ? left + pw + gap : left + (wide - section.w) / 2, beside ? y + high - section.h : y);
      },
    };
  }

  /** 평면 조각 하나. 그리는 자리는 왼쪽 아래다 */
  private plan({ id, ramp }: StairIn, run: StairRun, i: number, pen: Lettering, t: number): Figure {
    const { from, to } = run.parts[i]!;
    const layer = ramp ? 'IfcRamp' : 'IfcStair';
    // 첫 오름이 도면의 축과 나란하게
    const way = Math.atan2(0 - run.noses[0]!.n[1], 0 - run.noses[0]!.n[0]);
    const off = way - (Math.round(way / (Math.PI / 2)) * Math.PI) / 2;
    const [c, z] = [Math.cos(off), Math.sin(off)];
    const turn = ([x, y]: Readonly<P2>): P2 => [x * c + y * z, y * c - x * z];
    const each = (p: readonly number[]): number[] => p.flatMap((v, k) => (k % 2 ? [] : turn([v, p[k + 1]!])));
    const treads = run.treads.slice(from, to + 1);
    const outline = treads.flatMap((x) => x.loops.map((l): PlanLine => ({ points: each(l), closed: true })));
    const walls = run.walls[i]!.map((l) => ({ ...l, points: each(l.points) }));
    const texts: TextLine[] = [];
    const lines: PlanLine[] = [];
    const text = (words: string, x: number, y: number, size = t): void => void texts.push({ text: words, x, y, height: size, width: pen.wide(words) * size });
    // 오르는 길
    const path = between(run, run.stations[from]!, run.stations[to + 1]!).map(turn);
    if (path.length > 1) lines.push(...arrow(path.flat(), pen.size));
    // 단의 번호: 길의 오른쪽, 폭의 넷째 자리
    if (run.kind !== 'ramp') {
      const least = treads.filter((x) => !x.landing).reduce((m, x) => Math.min(m, x.going), Infinity);
      const every = Math.max(1, Math.ceil((1.25 * t) / least));
      treads.forEach((x, k) => {
        const no = from + k + 1;
        if (x.landing) return;
        const edge = !treads[k - 1] || treads[k - 1]!.landing;
        if (no % every && !edge) return;
        if (edge && every > 1 && (no + 1) % every === 0) return;
        const [a, b] = [run.noses[from + k]!, run.noses[from + k + 1]!].map((l): P2 => [l.m[0] + (l.q[0] - l.m[0]) / 2, l.m[1] + (l.q[1] - l.m[1]) / 2]) as [P2, P2];
        const [px, py] = turn([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
        text(fmtCount(no), px, py);
      });
    }
    // 참의 크기
    for (const x of treads) {
      if (!x.landing) continue;
      seat(boxOf(each(x.loops[0]!)), [uiText('참'), `${this.say(x.going)} × ${this.say(x.wide)}`], path.flat(), pen, t, texts);
    }
    // 머리 위가 가장 낮은 데
    if (run.head && run.head.tread_ >= from && run.head.tread_ <= to) {
      const [hx, hy] = turn(run.head.at);
      const r = 0.6 * t;
      lines.push({ points: Array.from({ length: 16 }, (_, k) => [hx + r * Math.cos((k * Math.PI) / 8), hy + r * Math.sin((k * Math.PI) / 8)]).flat(), closed: true }, { points: [hx - r, hy, hx + r, hy], closed: false }, { points: [hx, hy - r, hx, hy + r], closed: false });
    }
    // 첫 오름의 폭: 앞 끝의 바깥에
    const nose = run.noses[from]!;
    const dims: { lines: PlanLine[]; texts: TextLine[] } = { lines: [], texts: [] };
    const out = turn(nose.n);
    const flat = Math.abs(out[0]) > 0.999 || Math.abs(out[1]) > 0.999;
    if (flat && !treads[0]?.landing) {
      const n: P2 = [Math.round(out[0]), Math.round(out[1])];
      const view = { n, u: (n[0] ? [0, 1] : [1, 0]) as P2 };
      const [p, q] = [turn(nose.p), turn(nose.q)].map((v) => v[0] * view.u[0] + v[1] * view.u[1]).sort((a, b) => a - b) as [number, number];
      const at = turn(nose.m);
      const base = at[0] * n[0] + at[1] * n[1];
      this.chain(view, [p, q], [[this.say(q - p)]], pen, undefined, base).draw(base, false, (...pts) => void dims.lines.push({ points: pts.flat(), closed: false }), (l) => void dims.texts.push(l));
      // 나선이나 참 위에 놓이면 적지 않는다: 표에 있다
      const segs = [...outline, ...walls].flatMap(({ points: v }) => v.flatMap((_, k) => (k % 2 ? [] : [v[k]!, v[k + 1]!, v[(k + 2) % v.length]!, v[(k + 3) % v.length]!])));
      const rim = bounds(dims.lines, dims.texts);
      const inset = 0.05 * t + 1e-3;
      if (touching(segs, [rim[0] + (n[0] < 0 ? 0 : 2 * inset), rim[1] + (n[1] < 0 ? 0 : 2 * inset), rim[2] - (n[0] > 0 ? 0 : 2 * inset), rim[3] - (n[1] > 0 ? 0 : 2 * inset)], 1)) (dims.lines.length = 0), (dims.texts.length = 0);
    }
    const title = [run.parts.length > 1 || run.parts[i]!.level ? run.parts[i]!.level : '', uiText('평면')].filter(Boolean).join(' ') + (run.parts.length > 1 && !run.parts[i]!.level ? ` ${i + 1}` : '');
    const b = bounds([...outline, ...walls, ...lines, ...dims.lines], [...texts, ...dims.texts]);
    const wide = Math.max(b[2] - b[0], pen.wide(title) * t);
    return {
      w: wide,
      h: b[3] - b[1] + 2 * t,
      draw: (sheet, x, y) => {
        const [dx, dy] = [x + (wide - (b[2] - b[0])) / 2 - b[0], y + 2 * t - b[1]];
        if (walls.length) sheet.elements.push({ id, layer: 'IfcWall', lines: walls.map((l) => moved(l, dx, dy)) });
        (sheet.beyond ??= []).push({ id, layer, lines: outline.map((l) => moved(l, dx, dy)) });
        sheet.signs!.push({ id, layer, lines: lines.map((l) => moved(l, dx, dy)), texts: [...texts.map((l) => ({ ...l, x: l.x + dx, y: l.y + dy })), { text: title, x: x + wide / 2, y: y + 0.6 * t, height: t, width: pen.wide(title) * t }] });
        sheet.tags!.push({ id, layer, lines: dims.lines.map((l) => moved(l, dx, dy)), texts: dims.texts.map((l) => ({ ...l, x: l.x + dx, y: l.y + dy })) });
      },
    };
  }

  /** words는 칸마다 긴 글과 짧은 글(칸에 들지 않으면 — 자세한 것은 표에 있다), from은 보조선이 시작하는 깊이 */
  private chain(view: { n: P2; u: P2 }, at: readonly number[], words: readonly (readonly string[])[], pen: Lettering, total?: string, from = 0): Chains {
    const t = DIM * pen.size;
    const said = words.map((l, i) => l.find((s) => pen.wide(s) * t * 1.1 < at[i + 1]! - at[i]!) ?? l.at(-1)!);
    return chainsOf(view, at.map((v) => ({ t: v, w: from })), () => [...said, ...(total === undefined ? [] : [total])], pen);
  }
  /** 편 단면. 그리는 자리는 왼쪽 아래다 */
  private section({ id, ramp }: StairIn, run: StairRun, pen: Lettering, t: number): Figure {
    const layer = ramp ? 'IfcRamp' : 'IfcStair';
    const lines: PlanLine[] = [];
    const texts: TextLine[] = [];
    const dims: { lines: PlanLine[]; texts: TextLine[] } = { lines: [], texts: [] };
    const all = run.cuts.flatMap((c) => c.lines);
    const zs = [...run.treads.map((x) => x.z), ...run.ends.flatMap((e) => e?.z ?? [])];
    const long = run.stations.at(-1)!;
    const body = bounds([...all, ...run.rail, { points: [-PAST, Math.min(...span(zs)), long + PAST, span(zs)[1]], closed: false }], []);
    // 앞 끝을 이은 선: 오름마다
    const pitch = run.kind === 'ramp' ? [] : run.flights.flatMap((f): PlanLine[] => (f.last - f.first < 1 ? [] : [{ points: Array.from({ length: f.last - f.first + 1 }, (_, i) => f.first + i).flatMap((k) => ((z) => (z === undefined ? [] : [run.stations[k]!, z]))(run.treads[k]?.z ?? run.ends[1]?.z)), closed: false }]));
    // 가장 낮은 머리 위
    if (run.head && run.head.clear > 0) {
      const { s, z, clear } = run.head;
      const a = 0.35 * t;
      lines.push({ points: [s, z, s, z + clear], closed: false }, ...[z, z + clear].map((v) => ({ points: [s - a, v - a, s + a, v + a], closed: false })));
      const words = this.say(clear);
      texts.push({ text: words, x: s - 0.9 * t, y: z + clear / 2, height: t, width: pen.wide(words) * t, turn: 90 });
    }
    // 아래: 오름의 길이와 참의 깊이. 오른쪽: 참과 바닥의 높이
    const spots: number[] = [];
    const words: string[][] = [];
    const [heights, climbs]: [number[], string[][]] = [[], []];
    run.flights.forEach((f, i) => {
      const [a, b] = [run.stations[f.first]!, run.stations[f.last]!];
      if (!spots.length) spots.push(a);
      if (b - a > 1e-3) {
        spots.push(b);
        words.push([...(f.slope === undefined ? [this.product(f.treads, f.goings, f.run)] : []), this.say(f.run)]);
      }
      const land = run.treads[f.last];
      if (land?.landing) {
        spots.push(run.stations[f.last + 1]!);
        words.push([`${uiText('참')} ${this.say(run.stations[f.last + 1]! - b)}`, this.say(run.stations[f.last + 1]! - b)]);
      }
      const foot = i ? run.treads[f.first - 1]?.z : run.ends[0]?.z;
      const top = land?.z ?? run.ends[1]?.z;
      if (foot === undefined || top === undefined) return;
      if (!heights.length) heights.push(foot);
      if (heights.at(-1) !== foot) return;
      heights.push(top);
      climbs.push([...(f.slope === undefined ? [this.product(f.last - f.first + 1, [f.low, f.high], top - foot)] : []), this.say(top - foot)]);
    });
    const put = (c: Chains, base: number, by: P2): void => c.draw(base, false, (...pts) => void dims.lines.push({ points: pts.flatMap(([x, y]) => [x + by[0], y + by[1]]), closed: false }), (l) => void dims.texts.push({ ...l, x: l.x + by[0], y: l.y + by[1] }));
    if (spots.length > 1) put(this.chain({ n: [0, -1], u: [1, 0] }, spots, words, pen, this.say(long), 0 - body[1]), 0 - body[1], [0, 0]);
    if (heights.length > 1) put(this.chain({ n: [1, 0], u: [0, 1] }, heights, climbs, pen, this.say(heights.at(-1)! - heights[0]!), body[2]), body[2], [0, 0]);
    // 층의 이름: 바닥의 위
    const label = (name: string, x: number, z: number): void => void (name && texts.push({ text: name, x, y: z + 0.9 * t, height: t, width: pen.wide(name) * t }));
    if (run.ends[0]) label(run.names[0], -PAST + (pen.wide(run.names[0]) * t) / 2, run.ends[0].z);
    if (run.ends[1]) label(run.names[1], long + PAST - (pen.wide(run.names[1]) * t) / 2, run.ends[1].z);
    for (const [k, name] of run.stops) label(name, (run.stations[k]! + run.stations[k + 1]!) / 2, run.treads[k]!.z);
    const title = uiText('오르는 길을 편 단면');
    const b = bounds([...all, ...run.rail, ...lines, ...dims.lines], [...texts, ...dims.texts]);
    const wide = Math.max(b[2] - b[0], pen.wide(title) * t);
    return {
      w: wide,
      h: b[3] - b[1] + 2 * t,
      draw: (sheet, x, y) => {
        const [dx, dy] = [x + (wide - (b[2] - b[0])) / 2 - b[0], y + 2 * t - b[1]];
        const go = (p: readonly number[]): number[] => p.map((v, k) => v + (k % 2 ? dy : dx));
        for (const c of run.cuts) {
          if (c.lines.length) sheet.elements.push({ id: c.id, layer: c.layer, lines: c.lines.map((l) => moved(l, dx, dy)) });
          if (c.own && c.regions.length) (sheet.fills ??= []).push({ id: c.id, layer: c.layer, regions: c.regions.map((r) => r.map(go)) });
        }
        if (run.rail.length) (sheet.beyond ??= []).push({ id, layer: 'IfcRailing', lines: run.rail.map((l) => moved(l, dx, dy)) });
        if (pitch.length) (sheet.overhead ??= []).push({ id, layer, lines: pitch.map((l) => moved(l, dx, dy)) });
        sheet.signs!.push({ id, layer, lines: lines.map((l) => moved(l, dx, dy)), texts: [...texts.map((l) => ({ ...l, x: l.x + dx, y: l.y + dy })), { text: title, x: x + wide / 2, y: y + 0.6 * t, height: t, width: pen.wide(title) * t }] });
        sheet.tags!.push({ id, layer, lines: dims.lines.map((l) => moved(l, dx, dy)), texts: dims.texts.map((l) => ({ ...l, x: l.x + dx, y: l.y + dy })) });
      },
    };
  }

  private notes(): string[] {
    const u = uiText;
    const set = (Object.entries(this.limits) as [Limit, number][]).map(([key, v]) => `${u(LIMIT_NAMES[key])} ${this.say(v)}`);
    return [
      u('단 높이는 이어진 두 디딤면의 높이의 차이이고, 첫 단은 아래 바닥에서, 마지막 단은 위 바닥까지입니다. 단 너비는 디딤판의 앞 끝에서 다음 디딤판의 앞 끝까지입니다. 모두 형상에서 잰 값입니다.'),
      u('머리 위 높이는 디딤판의 앞 끝들을 이은 선(파선)에서 위에 있는 것의 밑까지의 가장 짧은 연직 거리이고, 참에서는 바닥에서 잽니다. 평면의 십자 동그라미가 그 자리입니다.'),
      u('평면의 번호는 그 면까지 오른 단의 수입니다. 단면은 폭의 가운데를 따라 자른 것을 한 줄로 폈습니다. 난간의 높이는 디딤판의 앞 끝에서 잽니다.'),
      set.length ? `${u('견준 한계(넣은 값):')} ${set.join(' · ')}` : u('법이나 기준의 한계와 견주지 않았습니다.'),
      ...(this.files.length ? [`${u('함께 센 겹친 파일:')} ${this.files.join(' · ')}`] : []),
    ];
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    const first = this.found.stairs[0]!;
    return layCells(this.cells(pen), { id: first.id, layer: first.ramp ? 'IfcRamp' : 'IfcStair', notes: this.notes() }, this.k, pen, room);
  }

  /** 계단마다 한 줄, 그 밑에 오름과 참마다 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { k } = this;
    const unit = isFoot(k) ? 'ft' : this.unit.name;
    const len = (v: number | null | undefined): number | null => (v === null || v === undefined || !Number.isFinite(v) ? null : lengthNumber(v / k, k, this.digits));
    const named = (name: string): string => `${u(name)} (${unit})`;
    const head = [u('구분'), u('번호'), u('이름'), u('층'), u('꼴'), u('구간'), u('단의 수'), named('가장 낮은 단 높이'), named('가장 높은 단 높이'), named('가장 좁은 단 너비'), named('가장 넓은 단 너비'), named('좁은 끝에서 0.3 m인 데의 단 너비'), named('참의 깊이'), named('폭'), named('오른 높이'), named('수평 길이'), `${u('기울기')} (%)`, named('머리 위 높이'), named('디딤면에서 잰 머리 위 높이'), named('난간 왼쪽'), named('난간 오른쪽'), u('한계를 벗어난 것'), u('비고')];
    const out: (string | number | null)[][] = [head];
    for (const l of this.lines) {
      const { s, run, part, past } = l;
      const lead = (kind: string, spot = ''): (string | number | null)[] => [u(kind), s.mark, s.name, s.floor?.name ?? '', run ? u(KIND[run.kind]) : '', spot + (spot && part)];
      if (!run) {
        out.push([...lead(s.ramp ? '경사로' : '계단'), ...Array.from({ length: 16 }, () => null), u(WHY[s.gauge.why ?? 'apart'])]);
        continue;
      }
      const known = run.kind === 'ramp' ? [] : run.rises.flatMap((v) => v ?? []);
      const steps = run.treads.filter((x) => !x.landing && x.slope === undefined);
      const [r, g, w] = [known, steps.map((x) => x.going), run.treads.filter((x) => !x.landing).map((x) => x.wide)].map(span) as [P2, P2, P2];
      const inner = span(steps.flatMap((x) => x.inner ?? []))[0];
      const slope = run.treads.reduce((m, x) => Math.max(m, x.slope ?? 0), 0);
      const percent = (v: number): number | null => (v ? Number((v * 100).toFixed(2)) : null);
      const notes = this.rows({ ...l, past: [] }).slice(1);
      out.push([...lead(s.ramp ? '경사로' : '계단', part.trim()).slice(0, 5), part.trim(), known.length || null, len(r[0]), len(r[1]), len(g[0]), len(g[1]), len(inner), null, len(w[0]), len(run.flights.reduce((m, f) => m + f.total, 0)), len(run.stations.at(-1)), percent(slope), len(run.head?.clear), len(run.head?.tread), null, null, past.map((p) => this.beyond(p)).join(' · '), notes.join(' · ')]);
      run.flights.forEach((f, i) => {
        const own = run.rises.slice(f.first, f.last + 1).filter((v) => v !== null).length;
        const heads = run.treads.slice(f.first, f.last).flatMap((x) => (x.head ? [x.head] : []));
        const [clear, tread] = [span(heads.map((h) => h.clear))[0], span(heads.map((h) => h.tread))[0]];
        const steps_ = f.slope === undefined;
        out.push([...lead('오름', u(`오름 ${i + 1}`)), steps_ ? own : null, len(steps_ && own ? f.low : null), len(steps_ && own ? f.high : null), len(f.goings?.[0]), len(f.goings?.[1]), len(f.inners?.[0]), null, len(f.wides?.[0]), len(f.total), len(f.run), percent(f.slope ?? 0), len(clear), len(tread), len(f.rails[0]?.[0]), len(f.rails[1]?.[0]), '', '']);
        const land = run.treads[f.last];
        if (land?.landing) out.push([...lead('참', u(`참 ${i + 1}`)), null, null, null, null, null, null, len(land.going), len(land.wide), null, null, null, len(land.head?.clear), len(land.head?.tread), null, null, '', '']);
      });
    }
    return out;
  }
}

/** 그림 하나: 너비와 높이, 왼쪽 아래에서 그리기 */
interface Figure {
  w: number;
  h: number;
  draw: (sheet: PlanCut, x: number, y: number) => void;
}
const moved = (l: PlanLine, dx: number, dy: number): PlanLine => ({ ...l, points: l.points.map((v, i) => v + (i % 2 ? dy : dx)) });
function bounds(lines: readonly PlanLine[], texts: readonly TextLine[]): Box {
  const out: Box = [Infinity, Infinity, -Infinity, -Infinity];
  const put = (x: number, y: number): void => {
    out[0] = Math.min(out[0], x);
    out[1] = Math.min(out[1], y);
    out[2] = Math.max(out[2], x);
    out[3] = Math.max(out[3], y);
  };
  for (const { points: p } of lines) for (let i = 0; i + 1 < p.length; i += 2) put(p[i]!, p[i + 1]!);
  for (const l of texts) {
    const [w, h] = l.turn && Math.abs(l.turn % 180) > 45 ? [l.height, l.width] : [l.width, l.height];
    put(l.x - w / 2, l.y - h / 2);
    put(l.x + w / 2, l.y + h / 2);
  }
  return out;
}
/** 네모(참) 안에 글을 놓는다: 오르는 길에 닿지 않는 자리에, 두 줄로나 눕히거나 세운 한 줄로. 그런 자리가 없으면 가운데에 작게 */
function seat(b: Box, words: readonly string[], path: readonly number[], pen: Lettering, t: number, out: TextLine[]): void {
  const segs = path.flatMap((_, i) => (i % 2 || i + 3 >= path.length ? [] : [path[i]!, path[i + 1]!, path[i + 2]!, path[i + 3]!]));
  const one = words.join(' ');
  const [w, h] = [b[2] - b[0], b[3] - b[1]];
  const ways = [{ rows: words, turn: 0 }, { rows: [one], turn: 0 }, { rows: [one], turn: 90 }];
  for (const size of [t, 0.8 * t, 0.64 * t])
    for (const { rows, turn } of ways) {
      const [long, tall] = [rows.reduce((m, r) => Math.max(m, pen.wide(r)), 0) * size, (1.6 * rows.length - 0.6) * size];
      const [hw, hh] = turn ? [tall / 2, long / 2] : [long / 2, tall / 2];
      const pad = 0.35 * size;
      for (const fy of [0, 1, -1]) for (const fx of [0, 1, -1]) {
        const [x, y] = [(b[0] + b[2]) / 2 + fx * (w / 2 - hw - 2 * pad), (b[1] + b[3]) / 2 + fy * (h / 2 - hh - 2 * pad)];
        if (hw + pad > w / 2 || hh + pad > h / 2 || touching(segs, [x - hw - pad, y - hh - pad, x + hw + pad, y + hh + pad], 1)) continue;
        rows.forEach((text, k) => out.push({ text, x, y: y + (turn ? 0 : ((rows.length - 1) / 2 - k) * 1.6 * size), height: size, width: pen.wide(text) * size, ...(turn ? { turn } : {}) }));
        return;
      }
    }
  const size = 0.64 * t;
  out.push({ text: one, x: (b[0] + b[2]) / 2, y: b[1] + size, height: size, width: pen.wide(one) * size });
}
/** 길에서 s0부터 s1까지의 점들 */
function between({ path }: StairRun, s0: number, s1: number): P2[] {
  const out: P2[] = [];
  let at = 0;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1]!, path[i]!];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const spot = (s: number): P2 => ((f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f])(l ? (s - at) / l : 0);
    if (at + l > s0 + 1e-6 && at < s1 - 1e-6) {
      if (!out.length) out.push(spot(Math.max(s0, at)));
      out.push(spot(Math.min(s1, at + l)));
    }
    at += l;
  }
  return out.filter((p, i) => !i || Math.hypot(p[0] - out[i - 1]![0], p[1] - out[i - 1]![1]) > 1e-4);
}
