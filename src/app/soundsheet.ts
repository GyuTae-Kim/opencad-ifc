/**
 * 방과 방 사이의 소리의 표와 그림(118차, 순수 — DOM 없음): 방 짝마다 바라는 값과 합친 값과 약한 것과 틈, 틈마다의 자리와 넓이, 부위마다의 값, 층마다의 평면. 셈은 soundjobs.ts, 넣은 값은 soundbook.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells, 방의 글은 roomlabels.ts.
 *
 * - 합친 값은 0.1 dB까지 내려 적는다. 틈이 있는 짝의 값은 앞에 「<」를 붙인다: 넣은 값보다 못한 것이고, 얼마나 못한지는 셈하지 않는다
 * - 번호를 붙이는 짝은 바라는 값보다 모자라거나, 트였거나, 틈이 있는 것이다. 바라는 값을 하나도 넣지 않았으면 틈이 있는 짝 모두다. 바라는 값을 넣지 않은 짝도 표와 CSV에는 모두 적는다
 * - 평면: 번호를 붙인 짝 사이의 벽을 굵게, 뚫린 데는 가위표로. 위아래의 방은 아래층의 평면에 「↑」를 붙인 번호로
 * - 넓이는 m², 틈의 폭과 높이는 파일의 단위다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { DIM } from './chains';
import { coordDecimals } from './dxf';
import { plaque } from './climbmarks';
import { isFoot, sayer } from './footinch';
import { fmtCount, fmtNum } from './format';
import type { JoineryFloor } from './joinery';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { loopsIn } from './planarea';
import type { Paced, PlanCut, PlanLine } from './plancut';
import { roomLabels } from './roomlabels';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { boxOf, type Box } from './shelf';
import { decibelsOf, downTenth } from './soundbook';
import { type GapKind, type SoundFound, type SoundGap, type SoundKind, type SoundPair, type SoundPart, type SoundState, valueOf } from './soundjobs';
import { tableCells, type Table } from './thermsheet';

const LAYER = 'IfcSpace';
export const SOUND_STATES: Readonly<Record<SoundState, string>> = { low: '바라는 값에 못 미침', open: '벽 없이 트임', gap: '뚫린 틈이 있음', blind: '값이 빠짐', fine: '바라는 값 이상', free: '바라는 값 없음' };
export const SOUND_PARTS: Readonly<Record<SoundPart, string>> = { wall: '벽', floor: '바닥', door: '문', window: '창', glass: '유리벽' };
export const GAP_WORDS: Readonly<Record<GapKind, string>> = { open: '벽이 없는 데', hole: '비어 있는 구멍', pass: '관 둘레의 틈', tight: '구멍을 그리지 않은 관', duct: '두 방을 지나는 덕트', short: '벽이 위에 닿지 않음', slit: '벽 사이의 틈', hollow: '두 겹 벽의 속', blind: '위에 판이 없어 모름' };
const ORDER: readonly SoundState[] = ['low', 'open', 'gap', 'blind', 'fine', 'free'];
const two = (v: number): string => fmtNum(Number(v.toFixed(v < 0.1 ? 3 : 2)));
const dbText = (v: number): string => fmtNum(downTenth(v));

export interface SoundLine {
  /** 번호. 붙이지 않은 짝이면 빈 글 */
  no: string;
  pair: SoundPair;
}
export interface GapLine {
  no: string;
  pair: SoundPair;
  gap: SoundGap;
}
export class SoundBoard {
  readonly lines: SoundLine[];
  readonly gaps: GapLine[];
  readonly counts: Record<SoundState, number> & { pairs: number; care: number; wanted: number };
  /** 장면 좌표에 더하면 파일의 좌표(m)가 되는 것 */
  shift: readonly [number, number, number] = [0, 0, 0];
  private readonly unit: { name: string; toMetre: number };
  private readonly say: ReturnType<typeof sayer>;
  constructor(readonly found: SoundFound, unit: ModelIndexData['lengthUnit']) {
    const k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1;
    this.unit = { name: unit.name, toMetre: k };
    const words = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (row, total) => words(row.map((v) => v / k), total === undefined ? total : total / k);
    const any = !!found.set.wants?.length;
    const care = (p: SoundPair): boolean => (p.state === 'low' || p.state === 'open' || p.state === 'gap') && (!!p.want || !any);
    const rank = (p: SoundPair): number => (care(p) ? 0 : p.want ? 10 : 20) + ORDER.indexOf(p.state);
    const z = (p: SoundPair): number => this.floor(p)?.z ?? Infinity;
    const list = [...found.pairs].sort((p, q) => Number(care(q)) - Number(care(p)) || (care(p) ? z(p) - z(q) : 0) || rank(p) - rank(q) || z(p) - z(q) || this.name(p).localeCompare(this.name(q), undefined, { numeric: true }));
    let n = 0;
    this.lines = list.map((pair) => ({ no: care(pair) ? `S${++n}` : '', pair }));
    this.gaps = this.lines.flatMap(({ no, pair }) => pair.joint.gaps.map((gap) => ({ no, pair, gap })));
    const count = (state: SoundState): number => list.filter((p) => p.state === state).length;
    this.counts = { low: count('low'), open: count('open'), gap: count('gap'), blind: count('blind'), fine: count('fine'), free: count('free'), pairs: list.length, care: n, wanted: list.filter((p) => p.want).length };
  }
  private roomAt(i: number): SoundFound['site']['loss']['rooms'][number] {
    return this.found.site.loss.rooms[i]!;
  }
  floor({ joint }: SoundPair): JoineryFloor | null {
    return this.roomAt(joint.a).room.floor;
  }
  room(i: number): string {
    const { title, room } = this.roomAt(i);
    return title || `#${room.id}`;
  }
  name({ joint: { a, b } }: SoundPair): string {
    return `${this.room(a)} ↔ ${this.room(b)}`;
  }
  kindName({ part, name }: SoundKind): string {
    const own = name.map((x) => (typeof x === 'number' ? `${uiText('공기층')} ${x}` : x)).join(' + ');
    return part === 'glass' ? `${uiText(SOUND_PARTS[part])} ${own}`.trim() : own;
  }
  /** 합친 값의 글: 틈이 있으면 「< 50」 */
  value({ db, joint }: SoundPair): string {
    return db === undefined ? '-' : `${joint.gaps.length ? '< ' : ''}${dbText(db)}`;
  }
  /** 「D1 27 dB · 1.89 m²」 */
  weakText({ weak }: SoundPair): string {
    return weak ? `${this.kindName(this.found.site.kinds[weak.kind]!)} ${dbText(weak.db)} dB · ${two(weak.area)} m²` : '';
  }
  /** 그것만 고치면: 몇 dB여야 하는지, 안 되면 많아야 몇 dB까지인지 */
  fix({ weak, state }: SoundPair): string {
    if (!weak || state !== 'low') return '';
    return weak.need !== undefined && weak.need <= 100 ? `${fmtNum(Math.ceil(weak.need * 10 - 1e-6) / 10)} dB ${uiText('이상')}` : `${uiText('이것만으로는 안 됨')} (${uiText('많아야')} ${dbText(Math.min(weak.cap, 100))} dB)`;
  }
  /** 길이의 글 */
  long(v: number): string {
    const own = this.say([v])[0]!;
    return isFoot(this.unit.toMetre) ? own : `${own} ${this.unit.name}`;
  }
  /** 틈 하나: 「벽이 위에 닿지 않음 3000 × 600 mm · 1.8 m² · 덕트」 */
  gapText({ kind, w, h, area, ids }: SoundGap): string {
    return [[uiText(GAP_WORDS[kind]), w === undefined ? '' : h === undefined ? this.long(w) : `${this.long(w)} × ${this.long(h)}`].filter(Boolean).join(' '), area === undefined ? '' : `${two(area)} m²`, ...ids.map((id) => this.found.site.whom(id))].filter(Boolean).join(' · ');
  }
  /** 짝의 틈들: 갈래마다의 수와 넓이 */
  gapsText({ joint: { gaps } }: SoundPair): string {
    const by = new Map<GapKind, { n: number; area: number }>();
    for (const g of gaps) ((o) => ((o.n += 1), (o.area += g.area ?? 0)))(by.get(g.kind) ?? by.set(g.kind, { n: 0, area: 0 }).get(g.kind)!);
    return [...by].map(([k, { n, area }]) => [`${uiText(GAP_WORDS[k])}${n > 1 ? ` (${fmtCount(n)})` : ''}`, area ? `${two(area)} m²` : ''].filter(Boolean).join(' ')).join(' · ');
  }
  lacksText({ lacks }: SoundPair): string {
    return lacks.length ? `${uiText('값을 넣지 않은 부위')}: ${lacks.map((k) => this.kindName(this.found.site.kinds[k]!)).join(', ')}` : '';
  }
  /** 두 판을 견줄 때와 이슈에 적을 한 줄 */
  answer(p: SoundPair): string {
    return [uiText(SOUND_STATES[p.state]), p.db === undefined ? '' : `${this.value(p)} dB`, p.want ? `${uiText('바라는 값')} ${fmtNum(p.want.db)} dB` : ''].filter(Boolean).join(' · ');
  }

  notes(): string[] {
    const u = uiText;
    const { site } = this.found;
    const blank = site.blank.reduce((m, v) => m + v, 0);
    return [
      u('합친 값은 두 방 사이의 벽과 문과 창이 지나가게 하는 소리를 넓이로 고르게 한 것입니다: −10 log₁₀(Σ 넓이 × 10^(−dB/10) ÷ Σ 넓이). 넣은 값끼리만 견주고, 어느 나라의 기준에 맞는지는 말하지 않습니다.'),
      u('천장과 옆벽과 바닥을 타고 돌아가는 소리, 방의 울림, 문 밑의 틈은 보지 않았습니다. 뚫린 틈이 있는 짝은 넣은 값보다 못하고(<), 얼마나 못한지는 셈하지 않았습니다.'),
      ...(site.dry ? [u('설비가 벽을 지나는 자리를 찾지 못해, 관 둘레의 틈은 보지 못했습니다.')] : []),
      ...(blank > 0.05 ? [`${u('방으로 적히지 않은 데에 닿아 모르는 면:')} ${two(blank)} m²`] : []),
      ...(site.loss.bare ? [u(`형상이 없어 넣지 못한 방 ${fmtCount(site.loss.bare)}개`)] : []),
      ...(site.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.mute.join(' · ')}`] : []),
    ];
  }
  totals(): { key: string; name: string; text: string }[] {
    const used = new Map<string, number>();
    return this.lines.map(({ pair }) => {
      const name = [this.floor(pair)?.name ?? '', this.name(pair)].filter(Boolean).join(' · ');
      const nth = (used.get(name) ?? 0) + 1;
      used.set(name, nth);
      return { key: `${name} ${nth}`, name, text: [this.answer(pair), this.gapsText(pair)].filter(Boolean).join(' · ') };
    });
  }
  tables(): Table[] {
    const u = uiText;
    const { site, set } = this.found;
    return [
      {
        mark: u('방 짝마다의 소리'), count: u(`모두 ${fmtCount(this.lines.length)}개`),
        heads: [u('번호'), u('방과 방'), u('층'), `${u('바라는 값')} (dB)`, `${u('합친 값')} (dB)`, u('결과'), u('가장 약한 것'), u('그것만 고치면'), u('뚫린 틈'), u('비고')],
        rows: this.lines.map(({ no, pair: p }) => [no, this.name(p), this.floor(p)?.name ?? '', p.want ? fmtNum(p.want.db) : '', this.value(p), u(SOUND_STATES[p.state]), this.weakText(p), this.fix(p), this.gapsText(p), this.lacksText(p)]),
      },
      ...(this.gaps.length ? [{
        mark: u('뚫린 틈'), count: u(`모두 ${fmtCount(this.gaps.length)}곳`),
        heads: [u('번호'), u('방과 방'), u('층'), u('무엇'), `${u('넓이')} (m²)`],
        rows: this.gaps.map(({ no, pair, gap }) => [no, this.name(pair), this.floor(pair)?.name ?? '', this.gapText({ ...gap, area: undefined } as SoundGap), gap.area === undefined ? '-' : two(gap.area)]),
      }] : []),
      ...(site.kinds.length ? [{
        mark: u('부위마다의 값'), count: u(`모두 ${fmtCount(site.kinds.length)}가지`),
        heads: [u('부위'), u('갈래'), `${u('넓이')} (m²)`, `${u('막는 값')} (dB)`, u('파일에 적힌 글'), u('비고')],
        rows: site.kinds.map((k) => [this.kindName(k), u(SOUND_PARTS[k.part]), two(k.area), this.kindValue(k), k.told.join(' · '), this.kindRemark(k)]),
      }] : []),
      ...(set.wants?.length ? [{ mark: u('바라는 값'), count: '', heads: [u('방의 이름이나 번호'), u('맞은쪽 방의 이름이나 번호'), `${u('바라는 값')} (dB)`, u('맞는 짝')], rows: set.wants.map((w) => [w.a, w.b, fmtNum(w.db), fmtCount(this.found.pairs.filter((p) => p.want === w).length)]) }] : []),
    ];
  }
  /** 부위의 값: 넣은 것이나 파일에서 읽은 것들 */
  kindValue(k: SoundKind): string {
    const { set } = this.found;
    const given = valueOf(k, undefined, set);
    return given ? fmtNum(given.db) : [...new Set(k.told.map((t) => decibelsOf(t)))].flatMap((v) => (v === undefined ? [] : [fmtNum(v)])).join(' · ');
  }
  kindRemark(k: SoundKind): string {
    const { set } = this.found;
    return valueOf(k, undefined, set) ? uiText('넣은 값') : k.told.length ? uiText(k.told.some((t) => decibelsOf(t) === undefined) ? '수로 읽을 수 없음' : '파일에 적힌 값') : k.many ? uiText('겹마다 따로 그린 벽이라 합친 값을 넣어야 함') : uiText('값이 없음');
  }

  private get id(): ExpressId {
    return this.found.site.loss.rooms[0]!.room.id;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id } = this;
    const [first, ...rest] = this.tables().map((x) => tableCells([x], { id, layer: LAYER }, pen, room));
    const floors = [...new Map(this.found.site.loss.rooms.map((r) => [r.room.floor?.key ?? '', r.room.floor])).values()].sort((a, b) => (a?.z ?? Infinity) - (b?.z ?? Infinity));
    return [...first!, ...floors.map((f) => this.plan(f, pen)), ...rest.flat()];
  }
  private plan(floor: JoineryFloor | null, pen: Lettering): Cell {
    const { id } = this;
    const { rooms, prints } = this.found.site.loss;
    const t = DIM * pen.size;
    const own = rooms.filter((r) => (r.room.floor?.key ?? '') === (floor?.key ?? ''));
    const lines = this.lines.filter(({ no, pair }) => no && (this.floor(pair)?.key ?? '') === (floor?.key ?? ''));
    const [x0, y0, x1, y1] = own.map((r) => boxOf(r.segs)).reduce<Box>((m, b) => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    const pad = 4 * t;
    const legend = [uiText('모자라거나 틈이 있는 벽과 번호'), uiText('뚫린 틈의 자리')] as const;
    // 번호의 자리: 벽의 곁에서 서로 겹치지 않는 데
    const taken: Box[] = [];
    const marks = lines.map(({ no, pair: { joint } }) => {
      const text = joint.way === 'stack' ? `${no} ↑` : no;
      const [w, high] = [pen.wide(text) * t + 1.2 * t, 1.7 * t];
      const from: [number, number] = [joint.at[0], joint.at[1]];
      const free = ([a, b]: readonly [number, number]): boolean => !taken.some((k) => k[0] < a + w / 2 && k[2] > a - w / 2 && k[1] < b + high / 2 && k[3] > b - high / 2);
      let spot: [number, number] | null = joint.way === 'stack' && free(from) ? from : null;
      for (let r = 1.8; r < 14 && !spot; r += 1.4) for (let k = 0; k < 12 && !spot; k++) ((q: [number, number]) => free(q) && (spot = q))([from[0] + Math.cos((k * Math.PI) / 6 + 0.5) * r * t, from[1] + Math.sin((k * Math.PI) / 6 + 0.5) * r * t]);
      const [a, b] = spot ?? from;
      taken.push([a - w / 2, b - high / 2, a + w / 2, b + high / 2]);
      return { text, from, x: a, y: b, joint };
    });
    const { said, apart } = roomLabels(own.map((r) => ({ segs: r.segs, lines: [r.title || `#${r.room.id}`] })), pen, taken.map(([a, b, c, d]) => [a, b, c, b, c, d, a, d]));
    const at = floor?.z ?? 0;
    const art: NonNullable<KindCell['art']> = {
      wide: Math.max((9 + pen.wide(legend[0]) + pen.wide(legend[1])) * t, x1 - x0 + 2 * pad), high: y1 - y0 + 2 * pad, below: 2.2 * t, over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
        const go = (l: readonly number[]): number[] => l.map((v, i) => v + (i % 2 ? dy : dx));
        const rings = (s: readonly number[]): PlanLine[] => loopsIn(s).map((l) => ({ points: go(l), closed: true }));
        type Sign = NonNullable<PlanCut['signs']>[number];
        const wall: Sign = { id, layer: 'IfcWall', lines: prints(at + 0.3, at + 1.5).flatMap(rings), texts: [] };
        const bold: Sign = { id, layer: LAYER, lines: [], texts: [], bold: true };
        const sign: Sign = { id, layer: LAYER, lines: [], texts: [] };
        (sheet.beyond ??= []).push({ id, layer: LAYER, lines: own.flatMap((r) => rings(r.segs)) });
        const cross = (a: number, b: number): void => {
          for (const s of [1, -1]) bold.lines.push({ points: [a - 0.5 * t, b - 0.5 * t * s, a + 0.5 * t, b + 0.5 * t * s], closed: false });
        };
        for (const { joint, text, from, x: a, y: b } of marks) {
          for (const [p, q] of joint.lines) bold.lines.push({ points: go([...p, ...q]), closed: false });
          for (const g of joint.gaps) cross(g.at[0] + dx, g.at[1] + dy);
          const w = pen.wide(text) * t;
          sign.lines.push(plaque(a + dx, b + dy, w, t));
          sign.texts.push({ text, x: a + dx, y: b + dy, height: t, width: w });
          const edge = Math.min((w / 2 + 0.6 * t) / (Math.abs(from[0] - a) || 1e-9), (0.85 * t) / (Math.abs(from[1] - b) || 1e-9));
          if (edge < 1) sign.lines.push({ points: go([a + (from[0] - a) * edge, b + (from[1] - b) * edge, ...from]), closed: false });
        }
        for (const { lines: l, x: a, y: b, no } of said) {
          if (no) sign.lines.push(plaque(a + dx, b + dy, pen.wide(l[0]!) * t, t));
          l.forEach((text, k) => sign.texts.push({ text, x: a + dx, y: b + dy + (l.length / 2 - k - 0.5) * 1.6 * t, height: t, width: pen.wide(text) * t }));
        }
        const y = base - 1.1 * t;
        const say = (text: string, left: number): void => void sign.texts.push({ text, x: left + (pen.wide(text) * t) / 2, y, height: t, width: pen.wide(text) * t, left: true });
        bold.lines.push({ points: [x, y, x + 1.8 * t, y], closed: false });
        say(legend[0], x + 2.4 * t);
        const next = x + (4.2 + pen.wide(legend[0])) * t;
        cross(next + 0.6 * t, y);
        say(legend[1], next + 1.8 * t);
        sheet.signs!.push(wall, bold, sign);
      },
    };
    return kindCell({ id, layer: LAYER, plate: (...p) => plaque(...p), heads: [], lines: [], rows: apart, mark: `${floor?.name ?? uiText('층 없음')} ${uiText('소리 평면')}`, count: uiText(`고칠 짝 ${fmtCount(lines.length)}개`), art }, pen);
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen, room), { id: this.id, layer: LAYER, notes: this.notes() }, this.unit.toMetre, pen, room);
  }
  /** CSV: 짝마다 한 줄, 그 짝의 면마다 한 줄, 틈마다 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { toMetre: k } = this.unit;
    const { site, set } = this.found;
    const unit = ` (${isFoot(k) ? 'ft' : this.unit.name})`;
    const len = (v: number | undefined): number | null => (v === undefined ? null : Number((v / k).toFixed(Math.max(0, coordDecimals(k)))));
    const real = (v: number | undefined, d = 3): number | null => (v === undefined || !Number.isFinite(v) ? null : Number(v.toFixed(d)));
    const house = (f: JoineryFloor | null): [string, string] => [f?.house ?? '', !f ? '' : f.house && f.name.startsWith(`${f.house} · `) ? f.name.slice(f.house.length + 3) : f.name];
    const head = (kind: string, { no, pair }: SoundLine): (string | number | null)[] => [u(kind), ...house(this.floor(pair)), no, this.room(pair.joint.a), this.room(pair.joint.b)];
    return [
      [u('구분'), u('건물'), u('층'), u('번호'), u('방'), u('맞은쪽 방'), u('결과'), `${u('바라는 값')} (dB)`, `${u('합친 값')} (dB)`, u('틈이 있음'), u('무엇'), `${u('넓이')} (m²)`, `${u('막는 값')} (dB)`, u('파일에 적힌 글'), `${u('그것만 고치면')} (dB)`, `${u('폭')}${unit}`, `${u('높이')}${unit}`, `X${unit}`, `Y${unit}`, `Z${unit}`, u('비고')],
      ...this.lines.flatMap((l) => {
        const { joint, want, db, weak, state } = l.pair;
        const area = joint.pieces.reduce((m, p) => m + p.area, 0);
        return [
          [...head('방 짝', l), u(SOUND_STATES[state]), want?.db ?? null, db === undefined ? null : downTenth(db), joint.gaps.length ? u('있음') : '', this.weakText(l.pair), real(area), null, '', real(weak?.need, 1), null, null, null, null, null, this.lacksText(l.pair)],
          ...joint.pieces.map((p) => ((kind) => [...head('면', l), '', null, null, '', this.kindName(kind), real(p.area), valueOf(kind, p.told, set)?.db ?? null, p.told ?? '', null, null, null, null, null, null, u(SOUND_PARTS[kind.part])])(site.kinds[p.kind]!)),
          ...joint.gaps.map((g) => [...head('틈', l), '', null, null, '', u(GAP_WORDS[g.kind]), real(g.area, 4), null, '', null, len(g.w), len(g.h), ...g.at.map((v, i) => len(v + this.shift[i]!)), g.ids.map((x) => site.whom(x)).join(' · ')]),
        ];
      }),
    ];
  }
}
