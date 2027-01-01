/**
 * 천장도(108차, 순수 — DOM 없음): 층마다 천장 바로 아래에서 자르고 위를 올려다본 평면과, 방마다의 천장 · 재료마다의 넓이 · 천장에 달린 것 · 판의 나눔의 표. 모으는 것은 ceilingjobs.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells.
 *
 * - 방향은 바닥 평면과 같다. 왼쪽의 벽은 천장도에서도 왼쪽이다
 * - 선: 자른 벽과 기둥은 굵게, 높이나 재료가 다른 천장의 가와 판의 나눔은 가늘게, 보의 가는 파선이다. 기구는 기호로 그리고 쓴 기호의 뜻을 그 평면의 밑에 적는다(114차 — fixturemarks.ts). 고르면 위에서 본 둘레 그대로 그리고, 그때는 디퓨저에 대각선 둘을, 점검구에 하나를 긋는다
 * - 글: 가장 넓은 천장에 방의 이름과 높이와 재료를, 높이나 재료가 다른 천장마다 그 자리에 저마다의 높이와 재료를 적는다. 자리가 없으면 표에만 적는다. 기운 천장은 낮은 쪽에서 높은 쪽으로 화살표를 긋고 두 높이를 적는다
 * - 드러난 덕트와 배관(109차)은 위에서 본 둘레를 가늘게 긋고 갈래와 밑의 높이를 곁에 적는다
 * - 기구의 번호는 갈래의 글자(FIXTURE_MARKS)와 이름마다의 차례다. 기구에 들어가면 그 안에, 아니면 곁의 빈 데에 적는다
 * - 높이는 방의 바닥에서 잰 것이고 무엇에서 쟀는지 표에 적는다. 파일의 길이 단위로 적는다
 */
import type { ExpressId, FixtureKind, ModelIndexData } from '../contracts';
import { patchesOf } from './areagauge';
import { FIXTURE_MARKS, FIXTURE_WORDS, FIXTURES, RUN_WORDS } from './ceilingbook';
import { type CeilingFloor, type CeilingFound, type CeilingRoom, type Datum, type Exposed, type Fixture, type Height, heightsOf, type Over, RUN_KINDS, type TiledCeiling } from './ceilingjobs';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { type Look, lookOf, sampleRim, type Glyph, symbolOf, SYMBOLS, SYMBOL_WORDS } from './fixturemarks';
import { isFoot, sayer, type Say } from './footinch';
import { coordDecimals } from './dxf';
import { fmtCount, fmtNum } from './format';
import type { JoineryFloor } from './joinery';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { areaOf, Cover, loopsIn, type Segs } from './planarea';
import type { Paced, PlanCut, PlanLine } from './plancut';
import { seat, widthOf, type Lettering } from './roomtext';
import { uiText } from './screen';
import { boxOf, type Box } from './shelf';
import { crosses, Taken } from './sidetags';
import { tableCells, type Table } from './thermsheet';

export const CEILING_PEN: Lettering = { size: 1, wide: widthOf };
const LAYER = 'IfcCovering';
export const OVER_WORDS: Readonly<Record<Over, string>> = { ceiling: '천장', slab: '바닥판의 밑', roof: '지붕의 밑', beam: '보의 밑' };
export const DATUM_WORDS: Readonly<Record<Datum, string>> = { finish: '바닥 마감의 윗면', slab: '바닥판의 윗면', room: '방 요소의 밑' };
export const FIXED_WORDS: Readonly<Record<Fixture['fixed'], string>> = { in: '묻힘', on: '붙음', hung: '매닮' };
type Sign = NonNullable<PlanCut['signs']>[number];
const two = (v: number): string => fmtNum(Number(v.toFixed(2)));
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** 그림에 놓은 기구 하나(114차): 기호, 번호. 자리(box)와 둘레(rim)는 그린 것의 것이다 */
interface Shown extends Fixture {
  symbol: Glyph;
  look: Look;
  mark: string;
}
/** 같은 갈래와 이름의 기구들 */
interface Sort {
  mark: string;
  kind: FixtureKind;
  name: string;
  /** 놓인 차례(site.fixtures) */
  at: number[];
}

/** 디퓨저의 대각선: 네모면 제 귀끼리(돌린 집에서도 밖으로 나가지 않는다), 둥글거나 다른 꼴이면 안에 드는 네모의 것 */
function crossed({ rim, box: [a, b, c, d], at: [x, y] }: Fixture): PlanLine[] {
  const loops = loopsIn(rim);
  const r = Math.min(c - a, d - b) / 2 / Math.SQRT2;
  const p = loops.length === 1 && loops[0]!.length === 8 ? loops[0]! : [x - r, y - r, x + r, y - r, x + r, y + r, x - r, y + r];
  return [[0, 4], [2, 6]].map(([i, j]) => ({ points: [p[i!]!, p[i! + 1]!, p[j!]!, p[j! + 1]!], closed: false }));
}

export class CeilingBoard {
  readonly counts: { rooms: number; ceilings: number; fixtures: number; bared: number; tiled: number; whole: number; cut: number; stray: number; exposed: number };
  readonly sorts: Sort[];
  private readonly say: Say;
  private readonly rooms: readonly number[];
  private readonly heights: ReadonlyMap<number, Height[]>;
  private readonly unit: { name: string; toMetre: number };
  constructor(readonly found: CeilingFound, unit: ModelIndexData['lengthUnit']) {
    const { site, tiles } = found;
    const k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1;
    this.unit = { name: unit.name, toMetre: k };
    const words = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (row, total) => words(row.map((v) => v / k), total === undefined ? total : total / k);
    const z = (i: number): number => site.rooms[i]!.room.floor?.z ?? Infinity;
    this.rooms = [...site.rooms.keys()].sort((a, b) => z(a) - z(b) || natural.compare(this.name(a), this.name(b)) || a - b);
    this.heights = new Map(this.rooms.map((i) => [i, heightsOf(site.rooms[i]!)]));
    const by = new Map<string, Sort>();
    site.fixtures.forEach((f, i) => ((key) => (by.get(key) ?? by.set(key, { mark: '', kind: f.kind, name: f.name, at: [] }).get(key)!).at.push(i))(`${f.kind} ${f.name}`));
    this.sorts = FIXTURES.flatMap((kind) => [...by.values()].filter((s) => s.kind === kind).sort((a, b) => natural.compare(a.name, b.name)).map((s, i) => ({ ...s, mark: `${FIXTURE_MARKS[kind]}${i + 1}` })));
    this.counts = {
      rooms: site.rooms.length,
      ceilings: [...this.heights.values()].reduce((s, l) => s + l.filter((h) => h.over === 'ceiling').length, 0),
      fixtures: site.fixtures.length,
      bared: site.rooms.filter((r) => !r.patches.some((p) => p.over === 'ceiling')).length,
      tiled: tiles.length,
      whole: tiles.reduce((s, t) => s + t.tiled.whole, 0),
      cut: tiles.reduce((s, t) => s + t.tiled.cut, 0),
      stray: tiles.reduce((s, t) => s + t.stray.length, 0),
      exposed: new Set(site.exposed.flatMap((e) => e.parts.flatMap((p) => (p.of ? [] : [p.id])))).size,
    };
  }
  /** 드러나 지나가는 것들을 방의 차례로(109차) */
  private bare(): Exposed[] {
    const at = new Map(this.rooms.map((r, i) => [r, i]));
    return [...this.found.site.exposed].sort((a, b) => at.get(a.room)! - at.get(b.room)! || RUN_KINDS.indexOf(a.kind) - RUN_KINDS.indexOf(b.kind) || natural.compare(a.name, b.name));
  }
  private pieces({ parts }: Exposed): number {
    return new Set(parts.flatMap((p) => (p.of ? [] : [p.id]))).size;
  }
  private size({ w, h }: { w: number; h: number }): string {
    return `${this.one(w)} × ${this.one(h)}`;
  }
  private name(i: number): string {
    const { title, room } = this.found.site.rooms[i]!;
    return title || `#${room.id}`;
  }
  private floor(i: number): JoineryFloor | null {
    return this.found.site.rooms[i]!.room.floor;
  }
  one(v: number): string {
    return this.say([v])[0]!;
  }
  /** 높이의 글. 기운 천장은 두 높이 */
  tall({ low, high }: Pick<Height, 'low' | 'high'>): string {
    const [a, b] = [this.one(low), this.one(high)];
    return a === b ? a : `${a} ~ ${b}`;
  }
  /** 재료의 글: 천장이 아니면 무엇의 밑인지도 */
  stuff({ over, stuff }: Pick<Height, 'over' | 'stuff'>): string {
    return over === 'ceiling' ? stuff || uiText('재료 모름') : [uiText(OVER_WORDS[over]), stuff].filter(Boolean).join(' · ');
  }
  /** 두 판을 견줄 때: 방마다의 높이와 재료, 달린 것의 수 */
  totals(): { key: string; name: string; ceilings: string[]; fixtures: string[]; exposed: string[] }[] {
    return this.rooms.map((i) => {
      const f = this.floor(i);
      const own = this.sorts.flatMap((s) => ((n) => (n ? [`${[uiText(FIXTURE_WORDS[s.kind]), s.name].filter(Boolean).join(' ')} ${fmtCount(n)}`] : []))(s.at.filter((k) => this.found.site.fixtures[k]!.room === i).length));
      return { key: JSON.stringify([f?.name ?? '', this.name(i)]), name: [f?.name, this.name(i)].filter(Boolean).join(' · '), ceilings: this.heights.get(i)!.map((h) => `${this.stuff(h)} ${this.tall(h)}`), fixtures: own, exposed: this.bare().flatMap((e) => (e.room === i ? [`${[uiText(RUN_WORDS[e.kind]), e.name].filter(Boolean).join(' ')} ${fmtCount(this.pieces(e))} (${uiText('밑')} ${this.one(e.low)})`] : [])) };
    });
  }
  private low(i: number): number | undefined {
    return this.heights.get(i)!.reduce<number | undefined>((m, h) => (h.over === 'beam' && (m === undefined || h.low < m) ? h.low : m), undefined);
  }

  notes(): string[] {
    const u = uiText;
    const n = fmtCount;
    const { found: { site, set, untiled, tiles }, sorts } = this;
    // 방마다 따로 정한 크기(109차): 모든 방의 것과 다른 것만
    const apart = this.rooms.flatMap((i) => ((t) => (t && !(set.w && set.h && ((a, b) => a[0] === b[0] && a[1] === b[1])([t.ask.w, t.ask.h].sort(), [set.w, set.h].sort())) ? [`${this.name(i)} ${this.size(t.ask)}`] : []))(tiles.find((x) => x.room === i)));
    return [
      u('천장 바로 아래에서 자르고 위를 올려다본 그림입니다. 방향은 바닥 평면과 같습니다(거울처럼 뒤집지 않았습니다).'),
      u('천장의 높이는 방의 바닥에서 잰 것입니다. 바닥 마감이 있으면 그 윗면, 없으면 바닥판의 윗면, 둘 다 없으면 방 요소의 밑입니다. 무엇에서 쟀는지는 표에 있습니다.'),
      u('재료는 밑에서 보이는 켜의 것이고, 천장의 넓이는 면을 따라 잰 것입니다. 파일에서 천장을 뚫어 그린 기구의 자리만 빠져 있습니다.'),
      ...(site.fixtures.length && !set.rims ? [[u('기구의 기호는 앱이 정한 것이고 뜻은 평면마다의 밑에 있습니다. 등과 디퓨저와 그릴은 실제 크기와 방향이고, 작은 것은 종이에서 보이게 키웠습니다.'), ...((v) => (v ? [u(`종류가 적히지 않은 공기 구멍 ${n(v)}개는 디퓨저로 그렸습니다.`)] : []))(site.fixtures.filter((f) => f.kind === 'air' && !f.pre).length), ...((v) => (v ? [u(`무엇인지 알 수 없는 기구 ${n(v)}개는 위에서 본 둘레 그대로 그렸습니다.`)] : []))(site.fixtures.filter((f) => f.kind === 'etc').length)].join(' ')] : []),
      ...(sorts.some((s) => s.kind === 'hatch') ? [u('점검구는 정해진 클래스가 없어 이름으로 알아보았습니다.')] : []),
      ...(tiles.length ? [`${set.w && set.h ? `${u('판')} ${this.size({ w: set.w, h: set.h })} · ` : ''}${u(set.start === 'corner' ? '방의 귀에서 시작' : '가운데 맞춤')}. ${u('자른 판은 조각마다 하나로 셌고, 묻힌 기구의 자리는 뺐습니다.')} ${u('속에 난 구멍만 있는 판은 온 판으로 셌습니다.')}`] : []),
      ...(apart.length ? [`${u('판의 크기를 따로 정한 방:')} ${apart.join(' · ')}`] : []),
      ...(site.exposed.length ? [u('천장이 없는 데와 천장 밑을 지나는 덕트와 배관은 그 둘레와 밑의 높이를 적었습니다. 보온이 있으면 보온의 밑입니다. 바닥까지 내려오는 관은 넣지 않았습니다.')] : []),
      ...((hangs) => (!hangs ? [] : hangs.length ? [u(`행거 ${n(hangs.length)}개의 번호는 「덕트·배관 행거」의 것입니다.`)] : [u('「덕트·배관 행거」에 간격을 넣지 않아 행거를 그리지 못했습니다.')]))(this.found.hangs),
      ...(untiled ? [u(`판을 놓지 못한 천장 ${n(untiled)}개`)] : []),
      ...(site.hidden ? [u(`천장 위에 숨어 밑에서 보이지 않는 기구 ${n(site.hidden)}개는 넣지 않았습니다.`)] : []),
      ...(site.walled ? [u(`벽에 단 기구 ${n(site.walled)}개는 넣지 않았습니다.`)] : []),
      ...(site.loose ? [u(`어느 방에도 들지 않은 기구 ${n(site.loose)}개는 넣지 않았습니다.`)] : []),
      ...(site.rooms.some((r) => r.mixed) ? [`${u('바닥의 높이가 여럿이라 가장 넓은 바닥에서 잰 방:')} ${this.rooms.filter((i) => site.rooms[i]!.mixed).map((i) => this.name(i)).join(' · ')}`] : []),
      ...(site.bare ? [u(`형상이 없어 넣지 못한 방 ${n(site.bare)}개`)] : []),
      ...(site.odd ? [u(`형상을 셈하지 못해 넣지 못한 방 ${n(site.odd)}개`)] : []),
      ...(site.outside ? [u(`건물 밖의 공간이라 넣지 않은 방 ${n(site.outside)}개`)] : []),
      ...(site.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.mute.join(' · ')}`] : []),
    ];
  }

  private remark(i: number): string {
    const { open, mixed } = this.found.site.rooms[i]!;
    return [...(open > 0.01 ? [uiText(`위에 아무것도 없는 데 ${two(open)} m²`)] : []), ...(mixed ? [uiText('바닥의 높이가 여럿')] : [])].join(' · ');
  }
  /** 재료마다: 천장과, 천장이 없어 드러난 밑면 */
  private stuffs(): { name: string; area: number; rooms: Set<number>; over: Over }[] {
    const by = new Map<string, { name: string; area: number; rooms: Set<number>; over: Over }>();
    for (const [i, list] of this.heights)
      for (const h of list) {
        if (h.over === 'beam') continue;
        const name = this.stuff(h);
        const own = by.get(name) ?? { name, area: 0, rooms: new Set<number>(), over: h.over };
        own.area += h.area;
        own.rooms.add(i);
        by.set(name, own);
      }
    return [...by.values()].sort((a, b) => Number(a.over !== 'ceiling') - Number(b.over !== 'ceiling') || b.area - a.area);
  }
  private where(s: Sort): string {
    const by = new Map<number, number>();
    for (const k of s.at) ((r) => by.set(r, (by.get(r) ?? 0) + 1))(this.found.site.fixtures[k]!.room);
    return this.rooms.flatMap((i) => (by.has(i) ? [`${this.name(i)} ${fmtCount(by.get(i)!)}`] : [])).join(' · ');
  }
  private fixedOf(s: Sort): string {
    return (['in', 'on', 'hung'] as const).flatMap((f) => ((n) => (n ? [n === s.at.length ? uiText(FIXED_WORDS[f]) : `${uiText(FIXED_WORDS[f])} ${fmtCount(n)}`] : []))(s.at.filter((k) => this.found.site.fixtures[k]!.fixed === f).length)).join(' · ');
  }
  /** 비킨 기구들: 같은 번호와 거리끼리 */
  private strays({ stray, tiled: { grid } }: TiledCeiling): string {
    const by = new Map<string, number>();
    for (const { fixture, by: [a, b] } of stray) {
      const mark = this.sorts.find((s) => s.at.includes(fixture))!.mark;
      // 도면의 가로에 가까운 쪽을 먼저
      const [x, y] = Math.abs(grid.u[0]) >= Math.SQRT1_2 ? [a, b] : [b, a];
      const key = `${mark} ${this.one(x)} · ${this.one(y)}`;
      by.set(key, (by.get(key) ?? 0) + 1);
    }
    return [...by].map(([k, n]) => (n > 1 ? `${k} (${fmtCount(n)})` : k)).join(', ');
  }
  private get long(): string {
    return isFoot(this.unit.toMetre) ? 'ft-in' : this.unit.name;
  }

  tables(): Table[] {
    const u = uiText;
    const { site, tiles } = this.found;
    const all = (n: number): string => u(`모두 ${fmtCount(n)}개`);
    const rooms = this.rooms.flatMap((i): string[][] => {
      const list = this.heights.get(i)!.filter((h) => h.over !== 'beam');
      const beam = this.low(i);
      const r = site.rooms[i]!;
      const row = (h: Height | undefined, k: number): string[] => [k ? '' : this.name(i), k ? '' : (this.floor(i)?.name ?? ''), h ? this.tall(h) : '-', h ? this.stuff(h) : u('천장 없음'), h ? two(h.area) : '', k || beam === undefined ? '' : this.one(beam), k ? '' : u(DATUM_WORDS[r.datum]), k ? '' : this.remark(i)];
      return list.length ? list.map(row) : [row(undefined, 0)];
    });
    return [
      { mark: u('방마다의 천장'), count: all(this.rooms.length), heads: [u('방'), u('층'), `${u('천장 높이')} (${this.long})`, u('재료'), `${u('넓이')} (m²)`, `${u('보의 밑')} (${this.long})`, u('잰 데'), u('비고')], rows: rooms },
      { mark: u('천장 재료마다의 넓이'), count: '', heads: [u('재료'), `${u('넓이')} (m²)`, u('방의 수')], rows: this.stuffs().map((s) => [s.name, two(s.area), fmtCount(s.rooms.size)]) },
      ...(this.sorts.length ? [{ mark: u('천장에 달린 것'), count: all(site.fixtures.length), heads: [u('번호'), u('종류'), u('이름'), u('개수'), u('다는 법'), u('방')], rows: this.sorts.map((s) => [s.mark, u(FIXTURE_WORDS[s.kind]), s.name, fmtCount(s.at.length), this.fixedOf(s), this.where(s)]) }] : []),
      ...(site.exposed.length ? [{ mark: u('드러난 덕트와 배관'), count: all(this.counts.exposed), heads: [u('방'), u('종류'), u('이름'), u('개수'), `${u('가장 낮은 밑')} (${this.long})`], rows: this.bare().map((e) => [this.name(e.room), u(RUN_WORDS[e.kind]), e.name, fmtCount(this.pieces(e)), this.one(e.low)]) }] : []),
      ...(tiles.length
        ? [
            {
              mark: u('판의 나눔'), count: '',
              heads: [u('방'), `${u('천장 높이')} (${this.long})`, u('재료'), `${u('판')} (${this.long})`, u('온 판'), u('자른 판'), `${u('가장 좁은 조각')} (${this.long})`, u('판의 가운데에서 비킨 것')],
              rows: this.tiled().map((t) => [this.name(t.room), this.one(t.h), t.stuff || u('재료 모름'), this.size(t.ask), fmtCount(t.tiled.whole), fmtCount(t.tiled.cut), t.tiled.least === undefined ? '-' : this.one(t.tiled.least), this.strays(t)]),
            },
          ]
        : []),
    ];
  }
  private tiled(): TiledCeiling[] {
    const at = new Map(this.rooms.map((r, i) => [r, i]));
    return [...this.found.tiles].sort((a, b) => at.get(a.room)! - at.get(b.room)! || b.area - a.area);
  }

  private get id(): ExpressId {
    return this.found.site.rooms[0]!.room.id;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id } = this;
    const plans = this.found.site.floors.map((f): Cell =>
      kindCell({
        id, layer: LAYER, plate: (...at) => plaque(...at), mark: f.floor?.name ?? uiText('층 없음'), count: uiText(`모두 ${fmtCount(f.rooms.length)}개`),
        rows: [uiText(`자른 높이: 층의 바닥에서 ${this.one(f.cut - (f.floor?.z ?? 0))}`)], heads: [], lines: [], art: this.art(f, pen),
      }, pen));
    return [...plans, ...tableCells(this.tables(), { id, layer: LAYER }, pen, room)];
  }

  /** 한 층의 그림 */
  private art(f: CeilingFloor, pen: Lettering): KindCell['art'] {
    const { site, tiles } = this.found;
    const t = DIM * pen.size;
    const own = [...f.rooms];
    const [x0, y0, x1, y1] = [...own.map((i) => boxOf(site.rooms[i]!.segs)), ...f.walls.map((w) => boxOf(w.segs))].reduce<Box>((m, b) => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    const pad = 1.5 * t;
    const legend = this.legend(own, pen, x1 - x0 + 2 * pad);
    return {
      wide: Math.max(x1 - x0 + 2 * pad, legend.wide),
      high: y1 - y0 + 2 * pad,
      below: legend.high,
      over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
        const go = (p: readonly number[]): number[] => p.map((v, i) => v + (i % 2 ? dy : dx));
        const ring = (p: readonly number[]): PlanLine => ({ points: go(p), closed: true });
        const line = (...p: number[]): PlanLine => ({ points: go(p), closed: false });
        const quad = (b: Box): Parameters<Taken['text']>[0] => [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
        for (const w of f.walls) sheet.elements.push({ id: w.id, layer: w.layer, lines: loopsIn(w.segs).map(ring) });
        const taken = new Taken(6 * t);
        // 글이 덮지 않을 선: 벽과 보의 둘레. 빈 데가 없으면 덮는다(글자 둘레를 희게 비우므로 읽히기는 한다)
        for (const segs of [...f.walls.map((w) => w.segs), ...own.flatMap((i) => this.heights.get(i)!.flatMap((h) => (h.over === 'beam' ? h.patches.map((p) => p.segs) : [])))]) for (let k = 0; k < segs.length; k += 4) taken.line([segs[k]!, segs[k + 1]!], [segs[k + 2]!, segs[k + 3]!]);
        const said: Sign = { id: this.id, layer: LAYER, lines: [], texts: [] };
        const mine = new Map<number, Shown[]>();
        for (const s of this.shown(own, t)) (mine.get(s.room) ?? mine.set(s.room, []).get(s.room)!).push(s);
        const stamp = (id: ExpressId, { lines, fills, text }: Look, word: string, turn: (p: readonly number[]) => number[]): void => {
          sheet.signs!.push({ id, layer: 'IfcDistributionElement', lines: lines.map((l) => ({ ...l, points: turn(l.points) })), texts: text ? [((p) => ({ text: text.text, x: p[0]!, y: p[1]!, height: t, width: pen.wide(text.text) * t }))(turn(text.at))] : [], bold: true });
          if (fills.length) (sheet.fills ??= []).push({ id, layer: 'IfcDistributionElement', regions: fills.map((p) => [turn(p)]), mat: uiText(word), look: { tone: 0.15, color: 7, strokes: [] } });
        };
        const put = (text: string, cx: number, cy: number): void => void said.texts.push({ text, x: cx + dx, y: cy + dy, height: t, width: pen.wide(text) * t });
        for (const i of own) {
          const r = site.rooms[i]!;
          const list = this.heights.get(i)!;
          for (const h of list) {
            const lines = h.patches.flatMap((p) => loopsIn(p.segs)).map(ring);
            (h.over === 'beam' ? (sheet.overhead ??= []) : (sheet.beyond ??= [])).push({ id: h.patches[0]!.id, layer: h.over === 'beam' ? 'IfcBeam' : h.over === 'ceiling' ? LAYER : h.over === 'roof' ? 'IfcRoof' : 'IfcSlab', lines });
          }
          for (const q of tiles) if (q.room === i) (sheet.beyond ??= []).push({ id: r.room.id, layer: LAYER, lines: q.tiled.lines.flatMap((_, k, l) => (k % 4 ? [] : [line(l[k]!, l[k + 1]!, l[k + 2]!, l[k + 3]!)])) });
          for (const s of mine.get(i) ?? []) stamp(s.id, s.look, SYMBOL_WORDS[s.symbol], go);
          // 드러나 지나가는 것들(109차): 밑이 낮은 것이 앞이다
          const bare = site.exposed.filter((e) => e.room === i);
          for (const p of bare.flatMap((e) => e.parts)) (sheet.beyond ??= []).push({ id: p.id, layer: p.layer, lines: loopsIn(p.segs).map(ring) });
          this.letter(i, r, list, bare, mine.get(i) ?? [], pen, put, (l) => said.lines.push(line(...l)), taken, quad);
        }
        for (const i of own)
          for (const s of mine.get(i) ?? []) {
            const { mark } = s;
            const [w, h] = [pen.wide(mark) * t, t];
            const [a, b, c, d] = s.box;
            const g = 0.25 * t;
            // 대각선이 없고 네 귀가 다 둘레의 안이면 그 안에
            const rim = new Cover(s.rim);
            const holds = s.look.lines.length === 1 && !s.look.text && !s.look.fills.length && [-1, 1].every((p) => [-1, 1].every((q) => rim.has(s.at[0] + p * (w / 2 + 0.1 * t), s.at[1] + q * (h / 2 + 0.1 * t))));
            const spots: [number, number][] = [...(holds ? [[s.at[0], s.at[1]] as [number, number]] : []), [c + g + w / 2, s.at[1]], [a - g - w / 2, s.at[1]], [s.at[0], d + g + h / 2], [s.at[0], b - g - h / 2], [c + g + w / 2, d + h / 2], [a - g - w / 2, d + h / 2], [c + g + w / 2, b - h / 2], [a - g - w / 2, b - h / 2]];
            const others = (q: Box): boolean => (mine.get(i) ?? []).some((o) => o !== s && o.box[0] < q[2] && o.box[2] > q[0] && o.box[1] < q[3] && o.box[3] > q[1]);
            const free = spots.filter(([p, q]) => ((o: Box) => !taken.said(quad(o)) && !others(o))([p - w / 2, q - h / 2, p + w / 2, q + h / 2]));
            const spot = free.find(([p, q]) => ((o) => !taken.drawn(o, (l) => crosses(l, o)))(quad([p - w / 2 - g, q - h / 2, p + w / 2 + g, q + h / 2]))) ?? free[0];
            if (!spot) continue;
            put(mark, ...spot);
            taken.text(quad([spot[0] - w / 2, spot[1] - h / 2, spot[0] + w / 2, spot[1] + h / 2]));
          }
        // 행거의 자리와 번호(126차): 번호는 「덕트·배관 행거」의 것이다
        const hangs = (this.found.hangs ?? []).filter((h) => h.floor === (f.floor?.key ?? ''));
        const bars = hangs.map(({ at: [hx, hy], way: [ux, uy], half }) => ((o) => [hx - ux * o, hy - uy * o, hx + ux * o, hy + uy * o] as const)(half + 0.5 * t));
        for (const [a, b, c, d] of bars) taken.line([a, b], [c, d]);
        if (hangs.length) sheet.signs!.push({ id: this.id, layer: 'IfcDiscreteAccessory', lines: bars.map((b) => line(...b)), texts: [], bold: true });
        for (const { no, at: [hx, hy], way: [ux, uy], half } of hangs) {
          const w = pen.wide(no) * t;
          const around = [1, 2.2, 3.4].flatMap((d) => [1, -1].map((s) => ((o) => [hx + ux * o, hy + uy * o] as const)(s * (half + d * t + (Math.abs(ux) * w + Math.abs(uy) * t) / 2))));
          const boxAt = ([cx, cy]: readonly [number, number]): Box => [cx - w / 2, cy - t / 2, cx + w / 2, cy + t / 2];
          const free = around.filter((p) => !taken.said(quad(boxAt(p))));
          const spot = free.find((p) => !taken.drawn(quad(boxAt(p)), (l) => crosses(l, quad(boxAt(p))))) ?? free[0];
          if (!spot) continue;
          put(no, ...spot);
          taken.text(quad(boxAt(spot)));
        }
        legend.put(x, base, (at, look, word, text) => {
          stamp(this.id, look, word, (p) => [...p]);
          if (text) said.texts.push({ text, x: at[0] + (pen.wide(text) * t) / 2, y: at[1], height: t, width: pen.wide(text) * t, left: true });
        });
        sheet.signs!.push(said);
      },
    };
  }
  /** 그 방들의 기구들을 그릴 꼴로 */
  private shown(rooms: readonly number[], t: number): Shown[] {
    const { site, set } = this.found;
    const marks = new Map(this.sorts.flatMap((s) => s.at.map((k) => [k, s.mark] as const)));
    const own = site.fixtures.flatMap((f, k) => (rooms.includes(f.room) ? [{ f, k }] : []));
    const cell = 2.5 * t;
    const spots = new Map<string, number[]>();
    const key = (x: number, y: number): string => `${Math.floor(x / cell)} ${Math.floor(y / cell)}`;
    for (const { f, k } of own) ((s) => (s ? s.push(k) : spots.set(key(...f.at), [k])))(spots.get(key(...f.at)));
    return own.map(({ f, k }): Shown => {
      const symbol = symbolOf(f.kind, f.pre);
      let look: Look;
      if (set.rims) {
        // 둘레 그대로: 디퓨저에 대각선 둘, 점검구에 하나
        const bare = lookOf('etc', f.rim, t);
        look = f.kind === 'hatch' ? lookOf('hatch', f.rim, t) : f.kind === 'air' ? { ...bare, lines: [...bare.lines, ...crossed(f)] } : bare;
      } else {
        // 곁의 기구: 기호가 겹칠 만큼 가까운 칸만 본다
        const near = [-1, 0, 1].flatMap((a) => [-1, 0, 1].flatMap((b) => spots.get(key(f.at[0] + a * cell, f.at[1] + b * cell)) ?? [])).reduce((m, o) => (o === k ? m : Math.min(m, ((g) => Math.hypot(g.at[0] - f.at[0], g.at[1] - f.at[1]))(site.fixtures[o]!))), Infinity);
        look = lookOf(symbol, f.rim, t, near);
      }
      return { ...f, symbol, look, box: look.box, rim: look.rim, mark: marks.get(k)! };
    });
  }
  /** 그 층에 쓴 기호와 뜻과 수(114차): 평면의 밑에, 너비에 드는 만큼 옆으로 늘어놓는다 */
  private legend(rooms: readonly number[], pen: Lettering, room: number): { wide: number; high: number; put(x: number, base: number, draw: (at: [number, number], look: Look, word: string, text: string) => void): void } {
    const t = DIM * pen.size;
    const used = this.found.set.rims ? [] : this.shown(rooms, t);
    const list = SYMBOLS.flatMap((symbol) => ((own) => (own.length ? [{ symbol, text: `${uiText(SYMBOL_WORDS[symbol])} ${fmtCount(own.length)}`, shapes: symbol === 'etc' || symbol === 'hatch' ? [false] : [...new Set(own.map((s) => s.look.round && !s.look.text && symbol !== 'sprinkler' && symbol !== 'sensor'))] }] : []))(used.filter((s) => s.symbol === symbol)));
    const lead = 1.3 + 2.8 * list.reduce((m, l) => Math.max(m, l.shapes.length), 1);
    const each = (lead + 1.2 + list.reduce((m, l) => Math.max(m, pen.wide(l.text)), 0)) * t;
    const cols = Math.max(1, Math.min(list.length, Math.floor(room / each)));
    const rows = Math.ceil(list.length / cols);
    return {
      wide: list.length ? each : 0,
      high: list.length ? (2.4 * rows + 0.4) * t : 0,
      put: (x, base, draw) => list.forEach(({ symbol, text, shapes }, k) => {
        const [cx, cy] = [x + (k % cols) * each, base - (1.4 + 2.4 * Math.floor(k / cols)) * t];
        shapes.forEach((round, i) => ((at: [number, number]) => draw([cx + lead * t, cy], lookOf(symbol, sampleRim(symbol, round, at, t), t), SYMBOL_WORDS[symbol], i ? '' : text))([cx + (1.3 + 2.8 * i) * t, cy]));
      }),
    };
  }
  /** 방의 이름과 천장마다의 높이와 재료 */
  private letter(i: number, r: CeilingRoom, list: readonly Height[], bare: readonly Exposed[], hung: readonly Fixture[], pen: Lettering, put: (text: string, x: number, y: number) => void, arrow: (l: number[]) => void, taken: Taken, quad: (b: Box) => Parameters<Taken['text']>[0]): void {
    const t = DIM * pen.size;
    const solid = hung.flatMap((s) => loopsIn(s.rim));
    const over = list.filter((h) => h.over !== 'beam');
    const rows = (h: Height | undefined, first: boolean): string[][] => {
      const [name, tall, stuff] = [this.name(i), h ? this.tallText(h) : uiText('천장 없음'), h ? (h.over === 'ceiling' ? this.stuff(h) : h.stuff) : ''];
      const full = [...(first ? [name] : []), tall, ...(stuff ? [stuff] : [])];
      // 좁은 방에는 높이의 수만
      const bare = h ? [this.tall(h)] : [];
      return first ? [full, [name, tall], [name, ...bare], [tall], bare, [name]].filter((l) => l.length) : [full, [tall], bare];
    };
    const seatIn = (loops: number[][], texts: string[][]): boolean => {
      const [big] = patchesOf(loops).sort((a, b) => b.area - a.area);
      if (!big) return false;
      const b = boxOf(big.loops[0]!);
      for (const around of [{ solid, loose: [] }, undefined])
        for (const lines of texts) {
          const w = lines.reduce((m, s) => Math.max(m, pen.wide(s) * t), 0) + 0.6 * t;
          const h = (lines.length * 1.6 + 0.4) * t;
          const spot = seat(big.loops, w, h, [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], around);
          if (!spot) continue;
          lines.forEach((s, k) => put(s, spot[0], spot[1] + ((lines.length - 1) / 2 - k) * 1.6 * t));
          taken.text(quad([spot[0] - w / 2, spot[1] - h / 2, spot[0] + w / 2, spot[1] + h / 2]));
          return true;
        }
      return false;
    };
    if (!over.length) return void seatIn(loopsIn(r.segs), rows(undefined, true));
    over.forEach((h, k) => {
      const big = h.patches.reduce((m, p) => (p.plan > m.plan ? p : m));
      if (big.ends) {
        // 낮은 쪽에서 높은 쪽으로, 기운 방향을 따라 천장의 가운데를 지난다
        const [gx, gy] = [big.plane[0], big.plane[1]];
        const l = Math.hypot(gx, gy);
        const [ux, uy] = [gx / l, gy / l];
        const b = boxOf(big.segs);
        const [cx, cy] = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
        const half = Math.min(2.5 * t, ((big.high - big.low) / l) * 0.4);
        const [px, py] = [cx - uy * 2.6 * t, cy + ux * 2.6 * t];
        const [hx, hy] = [px + ux * half, py + uy * half];
        arrow([px - ux * half, py - uy * half, hx, hy]);
        arrow([hx - (ux * 0.5 - uy * 0.25) * t, hy - (uy * 0.5 + ux * 0.25) * t, hx, hy, hx - (ux * 0.5 + uy * 0.25) * t, hy - (uy * 0.5 - ux * 0.25) * t]);
      }
      seatIn(loopsIn(big.segs), rows(h, !k));
    });
    // 보의 밑과 드러난 덕트와 배관의 밑: 그 곁에. 갈래와 높이가 같은 것은 가장 넓은 것에 한 번만
    const low = new Map<string, { text: string; at: Segs; all: Segs[] }>();
    for (const e of bare)
      for (const p of e.parts) {
        const text = `${uiText(RUN_WORDS[e.kind])} ${uiText('밑')} ${this.one(p.low)}`;
        const own = low.get(text);
        if (own) own.all.push(p.segs), areaOf(p.segs) > areaOf(own.at) && (own.at = p.segs);
        else low.set(text, { text, at: p.segs, all: [p.segs] });
      }
    for (const { text, at: main, all: segs } of [...list.flatMap((h) => (h.over === 'beam' ? [{ text: this.tallText(h), at: h.patches.reduce((m, p) => (p.plan > m.plan ? p : m)).segs, all: h.patches.map((p) => p.segs) }] : [])), ...low.values()]) {
      const w = pen.wide(text) * t;
      const b = boxOf(main);
      const [cx, cy, g] = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2, 0.6 * t];
      const room = boxOf(r.segs);
      const inside = new Cover(r.segs);
      const at = (x: number, y: number): Box => [x - w / 2, y - t / 2, x + w / 2, y + t / 2];
      const near: Box[] = [0, 1, -1].flatMap((d) => [at(b[2] + g + w / 2, cy + d * 3 * t), at(b[0] - g - w / 2, cy + d * 3 * t), at(cx + d * (w + t), b[3] + g + t / 2), at(cx + d * (w + t), b[1] - g - t / 2)]);
      const free = (o: Box): boolean => o[0] > room[0] && o[1] > room[1] && o[2] < room[2] && o[3] < room[3] && inside.has((o[0] + o[2]) / 2, (o[1] + o[3]) / 2) && !taken.said(quad(o)) && !hung.some((s) => s.box[0] < o[2] && s.box[2] > o[0] && s.box[1] < o[3] && s.box[3] > o[1]);
      const clean = (o: Box): boolean => free(o) && !taken.drawn(quad(o), (l) => crosses(l, quad(o)));
      // 비스듬한 보는 상자가 넓어 그 곁이 방 밖이기도 하다: 보에서 가까운 차례로 방 안을 훑는다
      const all = (): Box[] => {
        const n = Math.min(40, Math.ceil(Math.max(room[2] - room[0], room[3] - room[1]) / (1.5 * t)));
        return Array.from({ length: (2 * n + 1) ** 2 }, (_, k) => [(k % (2 * n + 1)) - n, Math.floor(k / (2 * n + 1)) - n] as const).sort(([a, c], [d, e]) => Math.hypot(a, c) - Math.hypot(d, e)).map(([a, c]) => at(cx + a * 1.5 * t, cy + c * 1.5 * t));
      };
      const beam = new Cover(segs.flat());
      const spot = near.find(clean) ?? all().find((o) => clean(o) && !beam.has((o[0] + o[2]) / 2, (o[1] + o[3]) / 2)) ?? near.find(free);
      if (!spot) continue;
      put(text, (spot[0] + spot[2]) / 2, (spot[1] + spot[3]) / 2);
      taken.text(quad(spot));
    }
  }
  private tallText(h: Height): string {
    return `${uiText(OVER_WORDS[h.over])} ${this.tall(h)}`;
  }

  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen, room), { id: this.id, layer: LAYER, notes: this.notes() }, this.unit.toMetre, pen, room);
  }
  /** CSV: 방의 천장마다, 재료마다, 달린 것마다, 판을 놓은 천장마다 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { site } = this.found;
    const { toMetre: k } = this.unit;
    const real = (v: number | undefined, d = 3): number | null => (v === undefined ? null : Number(v.toFixed(d)));
    const len = (v: number | undefined): number | null => (v === undefined ? null : Number((v / k).toFixed(Math.max(0, coordDecimals(k)))));
    const house = (f: JoineryFloor | null): [string, string] => [f?.house ?? '', !f ? '' : f.house && f.name.startsWith(`${f.house} · `) ? f.name.slice(f.house.length + 3) : f.name];
    const unit = isFoot(k) ? 'ft' : this.unit.name;
    const heads = ['구분', '건물', '층', '방', '번호', '종류', '재료'].map(u);
    const lengths = ['천장 높이', '높은 쪽의 높이', '기구의 밑'].map((s) => `${u(s)} (${unit})`);
    const row = (kind: string, i: number | null, rest: (string | number | null)[]): (string | number | null)[] => [u(kind), ...(i === null ? ['', '', ''] : [...house(this.floor(i)), this.name(i)]), ...rest];
    return [
      [...heads, u('이름'), ...lengths, `${u('넓이')} (m²)`, u('개수'), u('잰 데'), u('다는 법'), u('온 판'), u('자른 판'), `${u('가장 좁은 조각')} (${unit})`, `X (${unit})`, `Y (${unit})`, u('비고')],
      ...this.rooms.flatMap((i) => ((list) => (list.length ? list : [undefined]).map((h, n) => row('방의 천장', i, [h?.marks.join(' ') ?? '', h ? u(OVER_WORDS[h.over]) : u('천장 없음'), h?.stuff ?? '', '', len(h?.low), h && h.high - h.low > 5e-4 ? len(h.high) : null, null, real(h?.area), null, n ? '' : u(DATUM_WORDS[site.rooms[i]!.datum]), '', null, null, null, null, null, n ? '' : this.remark(i)])))(this.heights.get(i)!)),
      ...this.stuffs().map((s) => row('재료의 합계', null, ['', u(OVER_WORDS[s.over]), s.name, '', null, null, null, real(s.area), null, '', '', null, null, null, null, null, ''])),
      ...this.sorts.flatMap((s) => s.at.map((n) => ((f) => row('천장에 달린 것', f.room, [s.mark, u(FIXTURE_WORDS[s.kind]), '', s.name, null, null, len(f.h), null, 1, '', u(FIXED_WORDS[f.fixed]), null, null, null, len(f.at[0] + this.shift[0]), len(f.at[1] + this.shift[1]), '']))(site.fixtures[n]!))),
      ...this.bare().map((e) => row('드러난 덕트와 배관', e.room, ['', u(RUN_WORDS[e.kind]), '', e.name, null, null, len(e.low), null, this.pieces(e), '', '', null, null, null, null, null, ''])),
      ...this.tiled().map((q) => row('판의 나눔', q.room, ['', '', q.stuff, this.size(q.ask), len(q.h), null, null, real(q.area), null, '', '', q.tiled.whole, q.tiled.cut, len(q.tiled.least), null, null, this.strays(q)])),
    ];
  }
  /** 장면 좌표에 더하면 파일의 좌표(m)가 되는 것 */
  shift: readonly [number, number] = [0, 0];
}
