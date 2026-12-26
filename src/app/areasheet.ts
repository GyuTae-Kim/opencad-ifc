/**
 * 넓이의 표(91차, 순수 — DOM 없음): 층마다의 바닥 넓이를 바깥 면 · 중심선 · 안쪽 면의 세 기준으로 적고, 층마다 재는 선을 그린 그림 셋을 붙인다. 재는 것은 areajobs.ts · areagauge.ts, 칸은 kindcell.ts, 칸을 늘어놓는 것은 joinerysheet.ts layCells, DXF는 dxf.ts, CSV는 csv.ts.
 *
 * - 결정(2026-12-26): 셋 가운데 어느 것이 법이나 계약의 바닥 면적인지 앱이 정하지 않는다. 나라와 쓰임마다 다르고 발코니 · 필로티 · 뚫린 데를 넣는 법도 다르다. 그래서 재는 선을 그림으로 보이고, 넣지 않은 것을 저마다의 넓이로 따로 적는다
 * - 넓이는 0.01 m²까지 적는다(다른 단위면 그만한 자리까지). 합은 적은 값을 더한 것이라 표의 수를 더한 것과 같다. 방 넓이의 합은 방 마감표(82차)가 적는 값을 더한 것이다
 * - 파일에 층의 수량(Qto_BuildingStoreyBaseQuantities)이 적혀 있으면 어느 기준과 같은지, 어느 것과도 다른지 말한다. 명세에는 바깥벽의 어느 면까지인지 적혀 있지 않다(읽음). 다르다고 보는 차이는 0.005 m² · 1 mm와 값의 0.2% 가운데 큰 것이다(방 마감표와 같다)
 * - 재지 못한 층은 까닭을 적고 합에 넣지 않는다
 * - 방의 묶음은 사용자가 붙인 이름이다(areagroups.ts). 붙이지 않은 방은 한 줄로 모은다
 */
import type { ExpressId } from '../contracts';
import type { AreaWhy, Patch } from './areagauge';
import type { AreaLost, AreaFloor, AreasFound } from './areajobs';
import { DIM } from './chains';
import { coordDecimals } from './dxf';
import { isFoot, lengthNumber, sayer } from './footinch';
import { fmtCount, fmtNum } from './format';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import type { Paced, PlanCut, PlanLine } from './plancut';
import { widthOf, type Lettering } from './roomtext';
import { uiText } from './screen';
import { boxOf } from './shelf';

/** DXF에 적는 글자: 1:200에서 2 mm */
export const AREA_PEN: Lettering = { size: 2, wide: widthOf };
export const BASES = ['바깥 면', '중심선', '안쪽 면'] as const;
const NETS = ['바깥 면에서 뚫린 데를 뺀 것', '중심선에서 뚫린 데를 뺀 것', '안쪽 면에서 뚫린 데를 뺀 것'] as const;
const AROUNDS = ['바깥 면의 둘레', '중심선의 둘레', '안쪽 면의 둘레'] as const;
const WHY: Readonly<Record<AreaWhy, string>> = {
  none: '벽이 없어 둘러싼 데가 없음',
  open: '바깥벽이 이어지지 않아 재지 않음',
  corner: '바깥벽의 이웃한 두 면이 만나지 않아 재지 않음',
  odd: '바깥벽이 서로 엇갈려 재는 선을 만들 수 없어 재지 않음',
};
/** 다르다고 보는 차이(m², m)와 값의 몫 */
const [AREA, LONG, SHARE] = [5e-3, 1e-3, 2e-3];

/** 표에서 센 것 */
export interface AreaCounts {
  floors: number;
  /** 재지 못한 층, 벽이 없는 층, 바닥판이 없어 뚫린 데를 찾지 못한 층, 파일의 넓이가 어느 기준과도 다른 층, 굽은 벽이 있는 층, 재는 선 밖에 방이 있는 층 */
  failed: number;
  empty: number;
  blind: number;
  differs: number;
  bent: number;
  astray: number;
  rooms: number;
  groups: number;
}
/** 층의 줄 하나: 적은 글이 아니라 적은 자리까지 반올림한 수 */
interface Line {
  f: AreaFloor;
  sizes: number[];
  nets: (number | null)[];
  arounds: number[];
  voids: number | null;
  walls: number | null;
  rooms: number;
  outside: number | null;
  /** 바로 위층을 재지 못했으면 모른다(null) */
  under: number | null;
  notes: string[];
}
const LOST: Readonly<Record<AreaLost, string>> = { voids: '뚫린 데', walls: '벽과 기둥', outside: '벽 밖의 바닥', under: '위층 밑의 벽 밖' };
const total = (l: readonly Patch[]): number => l.reduce((s, p) => s + p.area, 0);

/** 넓이의 표 한 벌. groups는 방마다의 묶음, files는 함께 센 겹친 파일들의 이름 */
export class AreaBoard {
  readonly counts: AreaCounts;
  /** CSV에서 층의 줄마다의 층과, 그 칸의 열쇠 */
  readonly ids: readonly { floor: string; key: string }[];
  private readonly k: number;
  private readonly say: (m: number) => string;
  private readonly digits: number;
  private readonly lines: Line[];
  constructor(
    private readonly found: AreasFound,
    private readonly unit: { name: string; toMetre: number },
    private readonly files: readonly string[] = [],
    private readonly groups: ReadonlyMap<ExpressId, string> = new Map(),
  ) {
    const k = (this.k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1);
    const say = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (m) => say([m / k])[0]!;
    this.digits = Math.max(0, Math.round(2 + Math.log10(found.area.toSI)));
    const rooms = found.floors.flatMap((f) => f.rooms.map((r) => r.room.id));
    const c: AreaCounts = (this.counts = { floors: found.floors.length, failed: 0, empty: 0, blind: 0, differs: 0, bent: 0, astray: 0, rooms: rooms.length, groups: new Set(rooms.flatMap((id) => groups.get(id) ?? [])).size });
    this.lines = found.floors.map((f) => this.line(f));
    for (const f of found.floors) {
      if (f.why) f.why === 'none' ? c.empty++ : c.failed++;
      else if (!f.voids && !f.lost.includes('voids')) c.blind++;
      if (f.bent) c.bent++;
      if (f.astray) c.astray++;
    }
    this.ids = found.floors.map(({ floor }) => ({ floor: floor.key, key: floor.name }));
  }
  /** 적는 자리까지의 수(파일의 넓이 단위) */
  private size(v: number): number {
    return Number((v / this.found.area.toSI).toFixed(this.digits));
  }
  /** 방 마감표가 적는 수 */
  private roomSize(v: number): number {
    return Number((v / this.found.area.toSI).toPrecision(5));
  }
  private sum(l: readonly number[]): number {
    return Number(l.reduce((s, v) => s + v, 0).toFixed(6));
  }
  private text(v: number | null): string {
    return v === null ? '-' : fmtNum(v);
  }
  private line(f: AreaFloor): Line {
    const n = fmtCount;
    const [sizes, voids] = [(f.sizes ?? []).map((s) => this.size(s.area)), f.voids && this.size(total(f.voids))];
    const [outside, under, rooms] = [f.lost.includes('outside') ? null : this.size(total(f.outside)), f.veiled === undefined && !f.lost.includes('under') ? this.size(total(f.under)) : null, this.sum(f.rooms.map((r) => this.roomSize(r.area)))];
    const symbol = this.found.area.symbol;
    const notes = [
      ...(f.why ? [uiText(WHY[f.why])] : []),
      ...(f.voids?.length ? [uiText(`뚫린 데 ${n(f.voids.length)}곳 ${fmtNum(voids!)} ${symbol}`)] : []),
      ...(f.small ? [uiText(`0.1 m²가 안 되는 구멍 ${n(f.small)}개는 빼지 않음`)] : []),
      ...(f.slips.length ? [uiText(`바닥판이 기운 벽에 못 미친 틈 ${n(f.slips.length)}곳 ${fmtNum(this.size(total(f.slips)))} ${symbol}는 빼지 않음`)] : []),
      ...(f.sizes && !f.voids && !f.lost.includes('voids') ? [uiText(this.found.deckless ? '바닥판을 묻지 못해 뚫린 데를 찾지 못함' : '이 층의 바닥판이 없어 뚫린 데를 찾지 못함')] : []),
      ...(f.yards ? [uiText(`위가 트인 안마당 ${n(f.yards)}곳은 넣지 않음`)] : []),
      ...(f.lost.length ? [`${uiText('도형을 셈하지 못해 적지 않음:')} ${f.lost.map((k) => uiText(LOST[k])).join(' · ')}`] : []),
      ...(outside !== null && f.outside.length ? [uiText(`벽 밖의 바닥 ${fmtNum(outside)} ${symbol}(발코니 · 테라스 등): 넣지 않음`)] : []),
      ...(under !== null && f.under.length ? [uiText(`위층 밑의 벽 밖 ${fmtNum(under)} ${symbol}(필로티 등): 넣지 않음`)] : []),
      ...(f.veiled === undefined ? [] : [`${uiText('바로 위층을 재지 못해 「위층 밑의 벽 밖」을 적지 않음:')} ${f.veiled}`]),
      ...(f.glassy ? [uiText(`문이나 창만 있는 변 ${n(f.glassy)}곳: 양옆 벽의 끝과 창틀로 잼`)] : []),
      ...(f.sizes && f.loose ? [uiText(`건물을 두르지 않아 넣지 않은 벽 ${n(f.loose)}개(담 · 홀로 선 벽 등)`)] : []),
      ...(f.bent ? [uiText('굽은 벽은 화면에 그린 다각형으로 잼')] : []),
      ...(f.astray ? [uiText(`재는 선 밖에 있는 방 ${n(f.astray)}개: 방 넓이의 합에는 넣음`)] : []),
      ...(f.bare ? [uiText(`형상이 없어 더하지 않은 방 ${n(f.bare)}개`)] : []),
      ...this.told(f, rooms * this.found.area.toSI),
    ];
    return { f, sizes, nets: sizes.map((v) => (voids === null ? null : Number((v - voids).toFixed(6)))), arounds: (f.sizes ?? []).map((s) => s.around), voids: f.sizes ? voids : null, walls: f.sizes && f.walls !== null ? this.size(f.walls) : null, rooms, outside, under, notes };
  }
  /** 파일에 적힌 층의 수량이 어느 기준과 같은지 */
  private told({ said, sizes, voids, rooms }: AreaFloor, inRooms: number): string[] {
    if (!said) return [];
    const out: string[] = [];
    const same = (a: number, b: number, least: number): boolean => Math.abs(a - b) <= Math.max(least, SHARE * b);
    const put = (name: string, value: string, met: string | undefined, known: boolean): void => {
      if (!known) return;
      if (!met) this.counts.differs++;
      out.push(met ? uiText(`파일의 ${name} ${value}와 같은 것: ${met}`) : uiText(`파일의 ${name} ${value}와 같은 기준이 없음`));
    };
    const symbol = this.found.area.symbol;
    const area = (v: number): string => `${fmtNum(this.size(v))} ${symbol}`;
    const hole = voids ? total(voids) : 0;
    const ways = (sizes ?? []).flatMap((s, i): [string, number][] => [[uiText(BASES[i]!), s.area], ...(hole ? [[uiText(NETS[i]!), s.area - hole] as [string, number]] : [])]);
    const inner: [string, number][] = rooms.length ? [[uiText('방 넓이의 합'), inRooms]] : [];
    if (said.gross !== undefined) put('GrossFloorArea', area(said.gross), ways.find(([, v]) => same(said.gross!, v, AREA))?.[0], ways.length > 0);
    if (said.net !== undefined) put('NetFloorArea', area(said.net), [...inner, ...ways].find(([, v]) => same(said.net!, v, AREA))?.[0], inner.length + ways.length > 0);
    if (said.around !== undefined) put('GrossPerimeter', this.say(said.around), (sizes ?? []).flatMap((s, i) => (same(said.around!, s.around, LONG) ? [uiText(AROUNDS[i]!)] : []))[0], !!sizes);
    return out;
  }

  private notes(): string[] {
    const { found, counts: c } = this;
    const n = fmtCount;
    const symbol = found.area.symbol;
    const measured = this.lines.filter((l) => l.f.sizes);
    const most = measured.reduce<Line | null>((m, l) => (!m || l.sizes[0]! > m.sizes[0]! ? l : m), null);
    const { top } = found;
    // 재지 못한 층이 빠져 작을 수 있는 수에는 그 자리에 적는다(92차)
    const lost = top?.missing.length ? ` (${uiText('재지 못한 층이 빠진 값:')} ${top.missing.join(' · ')})` : '';
    return [
      uiText('재는 선: 층의 바닥에서 1.2 m 위에서 자른 바깥벽에서 잽니다. 바깥 면은 그 벽의 바깥쪽 면, 중심선은 두께의 가운데, 안쪽 면은 안쪽 면입니다. 안벽이 차지한 데는 셋 모두에 듭니다.'),
      uiText('셋 가운데 어느 것이 법이나 계약의 바닥 면적인지는 이 표가 정하지 않습니다. 발코니와 필로티와 뚫린 데를 넣는지도 나라와 쓰임마다 다릅니다.'),
      uiText('그림: 굵은 선이 재는 선, 옅게 칠한 데가 그 넓이, 가위표가 뚫린 데(계단 · 샤프트 · 두 층 높이의 방)입니다. 파선은 벽이 둘러싸지 않아 넣지 않은 데입니다.'),
      ...(this.lines.some((l) => l.outside && l.under) ? [uiText('「벽 밖의 바닥」과 「위층 밑의 벽 밖」은 서로 겹칠 수 있으니 더하지 마세요.')] : []),
      ...(top ? [uiText(`위에서 본 건물의 넓이: 바깥 면까지 ${fmtNum(this.size(top.bare))} ${symbol}, 지붕과 바닥판의 끝까지 ${fmtNum(this.size(top.eaves))} ${symbol}`) + lost] : []),
      ...(top?.sunk.length ? [`${uiText('위에서 본 넓이에서 지하로 보고 뺀 층(바닥이 기준 높이보다 0.5 m 넘게 낮음):')} ${top.sunk.join(' · ')}`] : []),
      ...(top?.missing.length ? [`${uiText('재지 못해 합과 위에서 본 넓이에 넣지 않은 층:')} ${top.missing.join(' · ')}`] : []),
      ...(most && measured.length > 1 ? [`${uiText('가장 넓은 층:')} ${most.f.floor.name} ${fmtNum(most.sizes[0]!)} ${symbol}(${uiText(BASES[0])})${lost}`] : []),
      ...(c.rooms ? [uiText(`방 넓이의 합: 방 요소(IfcSpace) ${n(c.rooms)}개의 바닥 넓이로, 방 마감표와 같은 값입니다.`)] : []),
      ...(this.files.length ? [`${uiText('함께 센 겹친 파일:')} ${this.files.join(' · ')}`] : []),
    ];
  }

  /** 묶음마다의 방: 붙인 이름의 차례, 붙이지 않은 것은 끝에 */
  private grouped(): { name: string; none: boolean; rooms: { floor: AreaFloor; id: ExpressId; area: number }[] }[] {
    const by = new Map<string, { floor: AreaFloor; id: ExpressId; area: number }[]>();
    for (const floor of this.found.floors) for (const { room, area } of floor.rooms) ((g) => by.get(g)?.push({ floor, id: room.id, area: this.roomSize(area) }) ?? by.set(g, [{ floor, id: room.id, area: this.roomSize(area) }]))(this.groups.get(room.id) ?? '');
    return [...by].sort(([a], [b]) => Number(!a) - Number(!b) || a.localeCompare(b, undefined, { numeric: true })).map(([name, rooms]) => ({ name: name || uiText('묶지 않은 방'), none: !name, rooms }));
  }

  private cells(pen: Lettering, { w: wide, h: high }: Room): Cell[] {
    const [first] = this.found.floors;
    const id = first!.rooms[0]?.room.id ?? 0;
    const layer = 'IfcWall';
    const plate = (x: number, y: number, wide: number, tall: number): PlanLine => ((a, b) => ({ points: [x - a, y - b, x + a, y - b, x + a, y + b, x - a, y + b], closed: true }))(wide / 2 + tall * 0.6, tall * 0.85);
    const symbol = this.found.area.symbol;
    const put = (of: Pick<KindCell, 'mark' | 'count' | 'rows' | 'heads' | 'lines'> & { art?: KindCell['art'] }): Cell => kindCell({ id, layer, plate, art: null, ...of }, pen);
    const t = DIM * pen.size;
    const out: Cell[] = [];
    // 층마다의 줄과 합. 한 쪽에 다 들지 않으면 여러 칸으로 나눈다
    const heads = [uiText('층'), ...BASES.map((b) => uiText(b)), uiText('뚫린 데'), ...NETS.map((b) => uiText(b)), uiText('방 넓이의 합'), uiText('벽과 기둥'), uiText('벽 밖의 바닥'), uiText('위층 밑의 벽 밖')];
    const cellsOf = (l: Line): (number | null)[] => (l.f.sizes ? [...l.sizes, l.voids, ...l.nets, l.rooms, l.walls, l.outside, l.under] : [null, null, null, null, null, null, null, l.rooms, null, l.f.why === 'none' ? l.outside : null, l.f.why === 'none' ? l.under : null]);
    const rows = this.lines.map((l) => [l.f.floor.name, ...cellsOf(l).map((v) => this.text(v))]);
    if (rows.length > 1) rows.push([this.counts.failed ? uiText(`합계(재지 못한 층 ${fmtCount(this.counts.failed)}개 빠짐)`) : uiText('합계'), ...cellsOf(this.lines[0]!).map((_, i) => ((l) => this.text(l.length ? this.sum(l) : null))(this.lines.flatMap((x) => cellsOf(x)[i] ?? [])))]);
    const most = Math.max(4, Math.floor((Math.min(high, 400 * t) / t - 26) / 1.75));
    /** 고른 칸들만의 표 */
    const table = (at: readonly number[], more: boolean): Cell[] =>
      Array.from({ length: Math.ceil(rows.length / most) }, (_, i) =>
        put({ mark: uiText('층마다의 넓이') + (i || more ? ` ${uiText('(이어서)')}` : ''), count: symbol, rows: [], heads: at.map((k) => heads[k]!), lines: rows.slice(i * most, (i + 1) * most).map((r, k) => ({ words: at.map((c) => r[c]!), ...(rows.length > 1 && i * most + k === rows.length - 1 ? { line: true } : {}) })) }),
      );
    const whole = table(heads.map((_, k) => k), false);
    // 용지보다 넓으면 넓이의 칸들과 나머지로 나눈다
    out.push(...(whole[0]!.w <= wide ? whole : [...table([0, 1, 2, 3, 4, 5, 6, 7], false), ...table([0, 8, 9, 10, 11], true)]));
    const groups = this.grouped();
    if (groups.some((g) => !g.none)) {
      const all = this.sum(groups.flatMap((g) => g.rooms.map((r) => r.area)));
      const line = (name: string, list: readonly { area: number }[]): string[] => ((v) => [name, fmtCount(list.length), fmtNum(v), all ? `${((v / all) * 100).toFixed(1)}%` : '-'])(this.sum(list.map((r) => r.area)));
      const own = groups.map((g) => ({ words: line(g.name, g.rooms) }));
      for (let i = 0; i < own.length; i += most) {
        out.push(put({ mark: uiText('방의 묶음') + (i ? ` ${uiText('(이어서)')}` : ''), count: symbol, rows: [], heads: [uiText('묶음'), uiText('방의 수'), uiText('넓이'), uiText('비율')], lines: [...own.slice(i, i + most), ...(i + most >= own.length ? [{ words: line(uiText('합계'), groups.flatMap((g) => g.rooms)), line: true }] : [])] }));
      }
    }
    // 모든 그림이 같은 축척이다
    for (const l of this.lines) {
      const { f } = l;
      out.push(
        put({
          mark: f.floor.name,
          count: '',
          rows: l.notes,
          heads: f.sizes ? [uiText('재는 선'), `${uiText('넓이')} (${symbol})`, `${uiText('뚫린 데를 뺀 넓이')} (${symbol})`, `${uiText('둘레')} (${isFoot(this.k) ? 'ft-in' : this.unit.name})`] : [uiText('방의 수'), `${uiText('방 넓이의 합')} (${symbol})`],
          lines: f.sizes ? BASES.map((b, i) => ({ words: [uiText(b), fmtNum(l.sizes[i]!), this.text(l.nets[i]!), this.say(l.arounds[i]!)] })) : [{ words: [fmtCount(f.rooms.length), fmtNum(l.rooms)] }],
          art: this.art(l, pen, id),
        }),
      );
    }
    return out;
  }
  /** 그림 셋: 기준마다 재는 선과 칠한 넓이. 재지 못한 층은 자른 벽만 하나 */
  private art({ f }: Line, pen: Lettering, id: ExpressId): KindCell['art'] {
    const t = DIM * pen.size;
    const all = [...f.cut.flatMap((r) => r[0]!), ...f.lines[0].flat(), ...[...f.outside, ...f.under].flatMap((p) => p.loops[0]!)];
    if (!all.length) return null;
    const [x0, y0, x1, y1] = boxOf(all);
    const [w, h] = [x1 - x0, y1 - y0];
    const apart = 3 * t;
    const views = f.sizes ? BASES.map((_, i) => i) : [-1];
    return {
      wide: views.length * w + (views.length - 1) * apart,
      high: h,
      below: f.sizes ? 1.8 * t : 0,
      over: 0,
      draw: (sheet: PlanCut, x: number, base: number, room: number): void => {
        const from = x + (room - views.length * w - (views.length - 1) * apart) / 2;
        const cut = { id, layer: 'IfcWall', lines: [] as PlanLine[], texts: [] as NonNullable<PlanCut['signs']>[number]['texts'] };
        views.forEach((basis, n) => {
          const [dx, dy] = [from + n * (w + apart) - x0, base - y0];
          const go = (p: readonly number[]): number[] => p.map((v, i) => v + (i % 2 ? dy : dx));
          const line = (p: readonly number[]): PlanLine => ({ points: go(p), closed: true });
          cut.lines.push(...f.cut.flatMap((r) => r.map(line)));
          const dashed = [...f.outside, ...f.under].flatMap((p) => p.loops.map(line));
          if (dashed.length) (sheet.overhead ??= []).push({ id, layer: 'IfcSlab', lines: dashed });
          if (basis < 0) return;
          const own = f.lines[basis]!;
          const voids = f.voids ?? [];
          // 칠: 재는 선의 속에서 뚫린 데를 뺀 것. 고리의 방향과 상관없이 홀짝으로 칠한다
          (sheet.fills ??= []).push({ id, layer: 'IfcSlab', regions: [[...own.map(go), ...voids.flatMap((v) => v.loops.map(go))]] });
          sheet.elements.push({ id, layer: 'IfcWall', lines: own.map(line) });
          for (const { loops } of voids) {
            cut.lines.push(...loops.map(line));
            const [a, b, c, d] = boxOf(loops[0]!);
            // 네모난 구멍에만 가위표를 긋는다: 다른 꼴에서는 밖으로 나간다
            if (loops.length === 1 && loops[0]!.length === 8) cut.lines.push(...[[0, 1, 4, 5], [2, 3, 6, 7]].map((q) => ({ points: go(q.map((i) => loops[0]![i]!)), closed: false })));
            else cut.lines.push({ points: go([a, b, c, d]), closed: false });
          }
          const name = uiText(BASES[basis]!);
          cut.texts.push({ text: name, x: from + n * (w + apart) + w / 2, y: base - 1.1 * t, height: t, width: pen.wide(name) * t });
        });
        sheet.signs!.push(cut);
      },
    };
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen, room), { id: this.found.floors[0]!.rooms[0]?.room.id ?? 0, layer: 'IfcWall', notes: this.notes() }, this.k, pen, room);
  }

  /** CSV의 줄들: 머리, 층마다 한 줄과 합, 위에서 본 넓이, 묶음마다(층마다의 것까지)와 방마다의 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { k } = this;
    const area = this.found.area.symbol;
    const long = isFoot(k) ? 'ft' : this.unit.name;
    const len = (v: number | undefined): number | null => (v === undefined ? null : lengthNumber(v / k, k, Math.max(0, coordDecimals(k) - 1)));
    const size = (v: number | undefined): number | null => (v === undefined ? null : this.size(v));
    const plain = (name: string, house = ''): string => (house && name.startsWith(`${house} · `) ? name.slice(house.length + 3) : name);
    const head = [u('구분'), u('건물'), u('층'), ...BASES.map((b) => `${u(b)} (${area})`), `${u('뚫린 데')} (${area})`, ...NETS.map((b) => `${u(b)} (${area})`), ...AROUNDS.map((b) => `${u(b)} (${long})`), `${u('벽과 기둥')} (${area})`, `${u('벽 밖의 바닥')} (${area})`, `${u('위층 밑의 벽 밖')} (${area})`, u('방의 수'), `${u('방 넓이의 합')} (${area})`, u('묶음'), u('번호'), u('방 이름'), `${u('파일')} GrossFloorArea (${area})`, `${u('파일')} NetFloorArea (${area})`, `${u('파일')} GrossPerimeter (${long})`, u('비고')];
    const three = [null, null, null];
    const out: (string | number | null)[][] = [head];
    const rows = this.lines.map((l) => ({ l, cells: l.f.sizes ? [...l.sizes, l.voids, ...l.nets, ...l.arounds.map(len), l.walls, l.outside, l.under] : [...three, null, ...three, ...three, null, ...(l.f.why === 'none' ? [l.outside, l.under] : [null, null])] }));
    for (const { l, cells } of rows) {
      const { floor, said, rooms } = l.f;
      out.push([u('층'), floor.house ?? '', plain(floor.name, floor.house), ...cells, rooms.length, l.rooms, '', '', '', size(said?.gross), size(said?.net), len(said?.around), l.notes.join(' · ')]);
    }
    const sums = rows[0]!.cells.map((_, i) => (i > 6 && i < 10 ? null : ((v) => (v.length ? this.sum(v) : null))(rows.flatMap((r) => r.cells[i] ?? []))));
    const lost = this.found.floors.filter((f) => f.why && f.why !== 'none').map((f) => f.floor.name);
    out.push([u('합계'), '', '', ...sums, this.counts.rooms, this.sum(this.lines.map((l) => l.rooms)), '', '', '', null, null, null, lost.length ? `${u('재지 못해 합과 위에서 본 넓이에 넣지 않은 층:')} ${lost.join(' · ')}` : '']);
    const { top } = this.found;
    const blank = (n: number): null[] => Array.from({ length: n }, () => null);
    const less = top?.missing.length ? [`${u('재지 못한 층이 빠진 값:')} ${top.missing.join(' · ')}`] : [];
    if (top) for (const [name, v] of [['위에서 본 넓이(바깥 면까지)', top.bare], ['위에서 본 넓이(지붕과 바닥판의 끝까지)', top.eaves]] as const) out.push([u(name), '', '', this.size(v), ...blank(12), null, null, '', '', '', null, null, null, [...less, ...(top.sunk.length ? [`${u('위에서 본 넓이에서 지하로 보고 뺀 층(바닥이 기준 높이보다 0.5 m 넘게 낮음):')} ${top.sunk.join(' · ')}`] : [])].join(' · ')]);
    const at = new Map(this.found.floors.flatMap((f) => f.rooms.map((r) => [r.room.id, r.room] as const)));
    for (const g of this.grouped()) {
      out.push([u('묶음'), '', '', ...blank(13), g.rooms.length, this.sum(g.rooms.map((r) => r.area)), g.name, '', '', null, null, null, '']);
      for (const f of this.found.floors) {
        const own = g.rooms.filter((r) => r.floor === f);
        if (own.length && this.found.floors.length > 1) out.push([u('묶음의 층'), f.floor.house ?? '', plain(f.floor.name, f.floor.house), ...blank(13), own.length, this.sum(own.map((r) => r.area)), g.name, '', '', null, null, null, '']);
        for (const r of own) ((fact) => out.push([u('방'), f.floor.house ?? '', plain(f.floor.name, f.floor.house), ...blank(13), null, r.area, g.name, fact.number, fact.name, null, null, null, '']))(at.get(r.id)!.fact);
      }
    }
    return out;
  }
}
