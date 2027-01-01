/**
 * 열관류율 표(104차, 순수 — DOM 없음): 부위마다의 열관류율과 켜, 층과 방위마다의 넓이와 창 넓이의 비, 눕힌 면과 땅과 난방하지 않는 방에 닿는 면, 열이 새는 이음, 그 합과 평균. 재는 것은 thermgauge.ts, 묶는 것은 thermjobs.ts, 열관류율은 thermbook.ts, 칸은 kindcell.ts.
 *
 * - 단위는 파일의 단위와 상관없이 m² · m · W/(m²·K)이다: 열관류율에 곱해 쓰는 수라 피트 파일에서도 그래야 맞는다
 * - 평균 열관류율은 열관류율을 아는 면에서만 낸다. 모르는 면이 있으면 그 넓이를 적고, 그만큼은 평균에 들지 않았다고 말한다. 이음은 ψ를 넣은 것만 더한다
 * - 앱은 어느 값이 맞는지나 법의 기준을 말하지 않는다. 한계는 사용자가 넣은 것이고, 넘은 것에만 표시한다
 */
import type { ExpressId } from '../contracts';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { fmtCount, fmtNum } from './format';
import { layCells, widthFor, wrapped, type Cell, type Room } from './joinerysheet';
import { kindCell } from './kindcell';
import type { Paced, PlanCut } from './plancut';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { COLD_WORDS, COLDS, FILM_WORDS, FILMS, PART_WORDS, PARTS, SEAM_WORDS, SEAMS, stackText, type Part } from './thermbook';
import type { ThermKind, ThermRow, ThermsFound } from './thermjobs';

const LAYER = 'IfcThermal';
/** 첫 칸과 칸 이름을 꺾는 너비(글자 높이의 배수): 용지가 좁으면 차례로 좁힌다. 끝 칸(켜)은 남은 너비에서 적어도 LEAST, 많아야 MOST */
const FOLDS = [[22, 8], [14, 6], [10, 4]] as const;
const [LEAST, MOST] = [14, 44];
export const WAYS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'] as const;
export const BY_WORDS = { given: '넣은 값', layers: '켜에서 셈', file: '파일에 적힘' } as const;
const UNIT = 'W/(m²·K)';
const area = (v: number): string => fmtNum(Number(v.toFixed(2)));
/** 열관류율은 소수 셋째 자리까지 */
export const uText = (v: number): string => fmtNum(Number(v.toFixed(3)));
/** 적힌 값과 다르다고 보는 차이 */
const apart = (a: number, b: number): boolean => Math.abs(a - b) > Math.max(5e-3, 0.01 * b);
/** 벽면에 서는 것들 */
const UPRIGHT: readonly Part[] = ['wall', 'window', 'door', 'glass', 'edge'];

/** 긴 글이 첫 칸과 끝 칸에 있는 표 하나(107차부터 방마다의 열손실 표도 쓴다) */
export interface Table {
  mark: string;
  count: string;
  heads: string[];
  rows: string[][];
}

/** 표들을 칸으로: 용지가 좁으면 첫 칸과 칸 이름을 꺾고, 높으면 나눈다 */
export function tableCells(tables: readonly Table[], { id, layer }: { id: ExpressId; layer: string }, pen: Lettering, { w: broad, h: high }: Room): Cell[] {
  const t = DIM * pen.size;
  const most = Math.max(4, Math.floor(Math.min(high, 400 * t) / t / 1.75 - 8));
  const out: Cell[] = [];
  for (const { mark, count, heads: all, rows: whole } of tables) {
    // 넣거나 적힌 것이 하나도 없는 칸은 두지 않는다
    const live = all.map((_, k) => !k || whole.some((w) => w[k]));
    const [heads, list] = [all.filter((_, k) => live[k]), whole.map((w) => w.filter((_, k) => live[k]))];
    /** 끝 칸을 뺀 칸들의 너비(kindcell.ts가 칸마다 1.2를 더한다)와, 끝 칸에 남는 너비 */
    const rest = (name: number, fold: number): number => heads.slice(0, -1).reduce((s, head, k) => s + 1.2 + [...wrapped(head, fold, pen.wide), ...list.flatMap((w) => (k ? [w[k]!] : wrapped(w[0]!, name, pen.wide)))].reduce((m, x) => Math.max(m, pen.wide(x)), 0), 0);
    const room = (name: number, fold: number): number => broad / t - rest(name, fold) - 2.6;
    const [name, fold] = FOLDS.find((f) => room(f[0], f[1]) >= LEAST) ?? FOLDS.at(-1)!;
    const tail = Math.min(MOST, Math.max(LEAST, room(name, fold)));
    const rows = list.flatMap((words) => {
      const [first, last] = [wrapped(words[0]!, name, pen.wide), words.at(-1) ? wrapped(words.at(-1)!, tail, pen.wide) : ['']];
      return Array.from({ length: Math.max(first.length, last.length) }, (_, i) => [first[i] ?? '', ...words.slice(1, -1).map((w) => (i ? '' : w)), last[i] ?? '']);
    });
    for (let i = 0; i < rows.length; i += most) out.push(kindCell({ id, layer, plate: (...at) => plaque(...at), art: null, rows: [], mark: i ? `${mark} ${uiText('(이어서)')}` : mark, count: i ? '' : count, heads, fold, lines: rows.slice(i, i + most).map((words) => ({ words })) }, pen));
  }
  return out;
}

export class ThermBoard {
  /** 온 넓이, 열관류율을 모르는 넓이, U × 넓이의 합(W/K), 이음의 합(W/K), 평균 */
  readonly sums: { area: number; blind: number; ua: number; seams: number; mean?: number };
  private readonly kinds: ThermKind[];
  /** toMetre는 파일의 길이 단위: 종이에 놓는 셈이 쓴다. 적는 수는 언제나 m와 m²다 */
  constructor(readonly found: ThermsFound, private readonly toMetre: number) {
    this.kinds = [...found.kinds].sort((a, b) => PARTS.indexOf(a.part) - PARTS.indexOf(b.part) || COLDS.indexOf(a.cold) - COLDS.indexOf(b.cold) || b.area - a.area);
    const known = this.kinds.filter((k) => k.solved.u !== undefined);
    const all = this.kinds.reduce((s, k) => s + k.area, 0);
    const lit = known.reduce((s, k) => s + k.area, 0);
    const ua = known.reduce((s, k) => s + k.area * k.solved.u!, 0);
    const seams = found.seams.reduce((s, x) => s + x.long * (found.set.psi?.[x.seam] ?? 0), 0);
    this.sums = { area: all, blind: all - lit, ua, seams, ...(lit > 1e-6 ? { mean: (ua + seams) / lit } : {}) };
  }
  get size(): number {
    return this.kinds.length;
  }
  /** 넣은 한계를 넘은 부위들. 밖의 공기에 닿는 것만 견준다 */
  get over(): ThermKind[] {
    const { limit = {} } = this.found.set;
    return this.kinds.filter((k) => k.cold === 'air' && k.solved.u !== undefined && limit[k.part] !== undefined && k.solved.u > limit[k.part]! + 5e-4);
  }
  /** 열관류율을 내지 못한 재료들 */
  get lacks(): string[] {
    return [...new Set(this.kinds.flatMap((k) => (k.solved.u === undefined ? k.solved.lacks : [])))];
  }
  /** 켜에서 낸 값과 파일에 적힌 값이 다른 부위들 */
  get differs(): ThermKind[] {
    return this.kinds.filter((k) => k.solved.made !== undefined && k.told.some((t) => apart(k.solved.made!, t)));
  }
  private levelName(i: number): string {
    return this.found.parts.floors[i]!.floor.name;
  }
  wayName(w: number): string {
    return w < 0 ? '' : uiText(this.found.parts.sure ? WAYS[w]! : ['뒤', '뒤 오른쪽', '오른쪽', '앞 오른쪽', '앞', '앞 왼쪽', '왼쪽', '뒤 왼쪽'][w]!);
  }
  layersText({ layers }: ThermKind): string {
    return (layers ?? []).filter((l) => l.thick > 0).map((l) => `${l.air ? uiText('공기층') : l.bare ? uiText('재료 모름') : l.name} ${fmtNum(Number((l.thick * 1000).toPrecision(5)))}`).join(' + ');
  }
  private limitText(k: ThermKind): string {
    const v = k.cold === 'air' ? this.found.set.limit?.[k.part] : undefined;
    return v === undefined ? '' : `${uText(v)}${this.over.includes(k) ? ` ${uiText('넘음')}` : ''}`;
  }
  /** 어디서 온 값인지, 없으면 왜 없는지. 긴 이름들은 CSV와 머리의 글에만 */
  private why(k: ThermKind, named = false): string {
    const { solved: s } = k;
    if (s.by) return uiText(BY_WORDS[s.by]);
    if (s.lacks.length) return uiText('열전도율 없음') + (named ? `: ${s.lacks.map((n) => n || uiText('재료 모름')).join(', ')}` : '');
    return uiText(s.gap ? '공기층의 열저항 없음' : '켜를 모름');
  }

  notes(): string[] {
    const { found, sums } = this;
    const { set, parts, found: g } = found;
    const u = uiText;
    const n = fmtCount;
    const names = (l: readonly number[]): string => l.map((i) => this.levelName(i)).join(' · ');
    const sum = (key: 'roof' | 'floor'): number => g.open.reduce((s, o) => s + o[key], 0);
    const films = FILMS.filter((f) => set.film?.[f] !== undefined).map((f) => `${u(FILM_WORDS[f])} ${fmtNum(set.film![f]!)}`);
    const cools = [...new Set(found.cooled)];
    return [
      u(`밖의 공기와 땅과 난방하지 않는 방에 닿는 면 ${area(sums.area)} m²입니다. 건물의 바깥 면에서 쟀고, 창과 문은 개구부의 크기입니다.`),
      ...(sums.mean === undefined ? [] : [u(`평균 열관류율은 ${uText(sums.mean)} ${UNIT}입니다. 열관류율에 넓이를 곱해 더하고, 이음의 ψ × 길이를 더해 넓이로 나눈 것입니다.`)]),
      ...(this.lacks.length ? [`${u('열전도율을 몰라 열관류율을 내지 못한 재료:')} ${this.lacks.map((l) => l || u('재료 모름')).join(' · ')}`] : []),
      ...(sums.blind > 0.005 ? [u(`열관류율을 모르는 면 ${area(sums.blind)} m²는 평균에 넣지 않았습니다.`)] : []),
      u('열관류율은 1 ÷ (안쪽 표면 열저항 + 켜마다의 두께 ÷ 열전도율 + 바깥쪽 표면 열저항)입니다. 켜 속의 샛기둥과 철물은 모릅니다.'),
      films.length ? `${u('넣은 표면 열저항 (m²·K/W):')} ${films.join(' · ')}${set.gap === undefined ? '' : ` · ${u('공기층')} ${fmtNum(set.gap)}`}` : u('표면 열저항을 넣지 않아 켜만으로 셈했습니다.'),
      u('한계와 열전도율과 ψ는 사용자가 넣은 값이거나 파일에 적힌 값입니다. 앱은 법의 기준값을 적지 않습니다.'),
      u(parts.sure ? '방위는 파일에 적힌 북쪽에서 센 여덟 쪽입니다.' : '파일에 북쪽이 적혀 있지 않아 앞 · 오른쪽 · 뒤 · 왼쪽으로 적었습니다. 앞쪽은 모형의 −Y 쪽입니다.'),
      u(`땅의 높이는 ${fmtNum(Number((set.ground ?? 0).toFixed(3)))} m로 봤습니다. 그보다 낮은 벽면과, 그 높이에서 0.6 m 위까지에 놓인 맨 아래층의 바닥이 땅에 닿는 것입니다.`),
      ...(cools.length ? [`${u('난방하지 않는 방으로 본 방:')} ${cools.join(' · ')}`] : []),
      ...(sum('roof') > 0.05 ? [u(`지붕판이 덮지 않은 자리 ${area(sum('roof'))} m²는 넣지 않았습니다(벽의 머리나 지붕창).`)] : []),
      ...(sum('floor') > 0.05 ? [u(`바닥판이 닿지 않은 자리 ${area(sum('floor'))} m²는 넣지 않았습니다(벽의 밑이나 바닥판을 그리지 않은 데).`)] : []),
      ...(g.lost.length ? [`${u('외곽선을 찾지 못해 넣지 못한 층:')} ${names(g.lost)}`] : []),
      ...(g.veiled.length ? [`${u('위나 아래의 층을 재지 못해 지붕이나 바닥을 모르는 층:')} ${names(g.veiled)}`] : []),
      ...(g.inner.length ? [u(`방 사이에 있거나 어느 쪽이 밖인지 알 수 없어 넣지 않은 창과 문은 ${n(g.inner.length)}개입니다.`)] : []),
      ...(parts.holes.some((h) => h.rough) ? [u('네모가 아닌 창과 문은 두른 네모의 넓이로 셌습니다.')] : []),
      ...(found.split.length ? [u(`밖에 쓰는 것인지가 속성(IsExternal)과 형상에서 다른 부재가 ${n(found.split.length)}개 있습니다. 셈은 형상을 따랐습니다.`)] : []),
      ...(parts.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${parts.mute.join(' · ')}`] : []),
    ];
  }

  tables(): Table[] {
    const u = uiText;
    const { found, sums } = this;
    const { set } = found;
    const out: Table[] = [];
    const kinds = this.kinds;
    out.push({
      mark: u('부위마다의 열관류율'), count: u(`모두 ${fmtCount(kinds.length)}가지`),
      heads: [u('번호'), u('부위'), u('닿는 데'), `${u('넓이')} (m²)`, `${u('열관류율')} (${UNIT})`, u('어디서'), u('파일에 적힌 값'), u('한계'), `${u('켜')} (mm)`],
      rows: kinds.map((k) => [stackText(k.name), u(PART_WORDS[k.part]), u(COLD_WORDS[k.cold]), area(k.area), k.solved.u === undefined ? '-' : uText(k.solved.u), this.why(k), k.told.map(uText).join(', ') + (this.differs.includes(k) ? ` ${u('켜와 다름')}` : ''), this.limitText(k), this.layersText(k)]),
    });
    // 층과 방위마다: 밖의 공기에 닿아 선 것만
    const upright = found.rows.filter((r) => r.kind.cold === 'air' && UPRIGHT.includes(r.kind.part) && r.way >= 0);
    const parts = UPRIGHT.filter((p) => upright.some((r) => r.kind.part === p));
    const line = (names: string[], l: readonly ThermRow[]): string[] => ((of) => [...names, ...parts.map((p) => area(of(p))), area(l.reduce((s, r) => s + r.area, 0)), ((glass, all) => (all > 0 ? `${fmtNum(Number(((100 * glass) / all).toFixed(1)))} %` : '-'))(of('window') + of('glass'), l.reduce((s, r) => s + r.area, 0))])((p: Part) => l.filter((r) => r.kind.part === p).reduce((s, r) => s + r.area, 0));
    const levels = [...new Set(upright.map((r) => r.level))].sort((a, b) => a - b);
    if (upright.length) {
      const by = (l: readonly ThermRow[]): number[] => [...new Set(l.map((r) => r.way))].sort((a, b) => a - b);
      out.push({
        mark: u('층과 방위마다의 넓이'), count: 'm²', heads: [u('층'), u('방위'), ...parts.map((p) => u(PART_WORDS[p])), u('합계'), u('창 넓이의 비')],
        rows: [
          ...levels.flatMap((i) => ((l) => [...by(l).map((w) => line([this.levelName(i), this.wayName(w)], l.filter((r) => r.way === w))), line([this.levelName(i), u('합계')], l)])(upright.filter((r) => r.level === i))),
          ...(levels.length > 1 ? [...by(upright).map((w) => line([u('모든 층'), this.wayName(w)], upright.filter((r) => r.way === w))), line([u('모든 층'), u('합계')], upright)] : []),
        ],
      });
    }
    const rest = found.rows.filter((r) => !upright.includes(r)).sort((a, b) => a.level - b.level || PARTS.indexOf(a.kind.part) - PARTS.indexOf(b.kind.part) || COLDS.indexOf(a.kind.cold) - COLDS.indexOf(b.kind.cold) || b.area - a.area);
    // 땅에 닿는 벽은 방위를 가리지 않는다
    const flat = new Map<string, { r: ThermRow; area: number }>();
    for (const r of rest) ((k) => ((f) => (f ? (f.area += r.area) : flat.set(k, { r, area: r.area })))(flat.get(k)))(`${r.level} ${r.kind.part} ${r.kind.cold} ${r.kind.key}`);
    if (flat.size) out.push({ mark: u('지붕과 바닥, 땅과 난방하지 않는 방에 닿는 면'), count: 'm²', heads: [u('층'), u('부위'), u('닿는 데'), u('넓이'), u('번호')], rows: [...flat.values()].map(({ r, area: a }) => [this.levelName(r.level), u(PART_WORDS[r.kind.part]), u(COLD_WORDS[r.kind.cold]), area(a), r.kind.name]) });
    const seams = [...found.seams].sort((a, b) => SEAMS.indexOf(a.seam) - SEAMS.indexOf(b.seam) || a.level - b.level);
    if (seams.length) {
      const psi = (s: (typeof seams)[number]): number | undefined => set.psi?.[s.seam];
      out.push({
        mark: u('열이 새는 이음'), count: 'm', heads: [u('이음'), u('층'), `${u('길이')} (m)`, 'ψ (W/(m·K))', `ψ × ${u('길이')} (W/K)`],
        rows: [...seams.map((s) => [u(SEAM_WORDS[s.seam]), this.levelName(s.level), area(s.long), psi(s) === undefined ? '-' : fmtNum(psi(s)!), psi(s) === undefined ? '-' : area(psi(s)! * s.long)]), ...(sums.seams ? [[u('합계'), '', '', '', area(sums.seams)]] : [])],
      });
    }
    const groups = PARTS.flatMap((p) => ((l) => (l.length ? [{ p, l }] : []))(kinds.filter((k) => k.part === p)));
    const mean = (l: readonly ThermKind[]): string[] => ((lit) => ((a, ua) => [area(l.reduce((s, k) => s + k.area, 0)), a ? uText(ua / a) : '-', a ? area(ua) : '-'])(lit.reduce((s, k) => s + k.area, 0), lit.reduce((s, k) => s + k.area * k.solved.u!, 0)))(l.filter((k) => k.solved.u !== undefined));
    out.push({
      mark: u('합계와 평균'), count: '', heads: [u('부위'), `${u('넓이')} (m²)`, `${u('평균 열관류율')} (${UNIT})`, `U × ${u('넓이')} (W/K)`],
      rows: [...groups.map(({ p, l }) => [u(PART_WORDS[p]), ...mean(l)]), ...(sums.seams ? [[u('열이 새는 이음'), '', '', area(sums.seams)]] : []), [u('합계'), area(sums.area), sums.mean === undefined ? '-' : uText(sums.mean), area(sums.ua + sums.seams)]],
    });
    if (found.split.length) {
      const by = new Map<string, number>();
      for (const s of found.split) ((k) => by.set(k, (by.get(k) ?? 0) + 1))(JSON.stringify([s.mark, s.said]));
      out.push({ mark: u('밖인지가 속성과 형상에서 다른 부재'), count: u(`모두 ${fmtCount(found.split.length)}개`), heads: [u('번호'), u('개수'), u('속성(IsExternal)'), u('형상')], rows: [...by].map(([k, c]) => ((x: [string, boolean]) => [x[0], fmtCount(c), u(x[1] ? '밖' : '안'), u(x[1] ? '안' : '밖')])(JSON.parse(k) as [string, boolean])) });
    }
    return out;
  }
  private get id(): ExpressId {
    return this.found.kinds[0]?.ids[0] ?? 0;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    return tableCells(this.tables(), { id: this.id, layer: LAYER }, pen, room);
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen, room), { id: this.id, layer: LAYER, notes: this.notes() }, this.toMetre > 0 && Number.isFinite(this.toMetre) ? this.toMetre : 1, pen, room);
  }
  /** CSV: 층과 방위와 부위마다 한 줄, 이음마다 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { found } = this;
    const real = (v: number, d = 6): number => Number(v.toFixed(d));
    const rows = [...found.rows].sort((a, b) => a.level - b.level || PARTS.indexOf(a.kind.part) - PARTS.indexOf(b.kind.part) || a.way - b.way || (a.kind.name < b.kind.name ? -1 : 1));
    return [
      [u('구분'), u('층'), u('부위'), u('닿는 데'), u('방위'), u('번호'), `${u('넓이')} (m²)`, `${u('길이')} (m)`, `${u('열관류율')} (${UNIT})`, 'ψ (W/(m·K))', u('어디서'), 'W/K', u('파일에 적힌 값'), u('한계'), `${u('켜')} (mm)`],
      ...rows.map((r) => ((k) => [u('면'), this.levelName(r.level), u(PART_WORDS[k.part]), u(COLD_WORDS[k.cold]), this.wayName(r.way), stackText(k.name), real(r.area, 4), null, k.solved.u === undefined ? null : real(k.solved.u), null, this.why(k, true), k.solved.u === undefined ? null : real(k.solved.u * r.area, 4), k.told.map((t) => real(t)).join(' · '), k.cold === 'air' ? (found.set.limit?.[k.part] ?? null) : null, this.layersText(k)])(r.kind)),
      ...found.seams.map((s) => ((psi) => [u('이음'), this.levelName(s.level), u(SEAM_WORDS[s.seam]), '', '', '', null, real(s.long, 4), null, psi ?? null, psi === undefined ? '' : u('넣은 값'), psi === undefined ? null : real(psi * s.long, 4), '', null, ''])(found.set.psi?.[s.seam])),
    ];
  }
}
