/**
 * 벽 종류표(83차, 순수 — DOM 없음): 벽의 종류마다 번호 · 두께 · 수평으로 자른 그림(켜마다 다른 무늬) · 켜의 재질과 두께 · 층마다의 개수와 길이와 넓이와 부피를 한 칸에 적는다.
 * 재는 것은 wallgauge.ts, 묶고 번호를 매기는 것은 walltypes.ts, 칸을 늘어놓는 것은 joinerysheet.ts layCells, DXF는 dxf.ts, CSV는 csv.ts.
 *
 * - 그림은 파일에 적힌 켜를 적힌 두께대로 쌓은 것이다. 위가 바깥이고(바깥을 아는 종류만), 모든 칸이 같은 축척이다. 형상의 두께가 켜의 합과 다르면 둘 다 적는다
 * - 무늬는 재질마다 하나이고 표에 나온 차례로 고른다. 결정(2026-12-25): 재질의 이름에서 무늬를 짐작하지 않는다(71차와 같음). 어느 무늬가 어느 재질인지는 지시선으로 잇는다. 공기층과 재질이 적히지 않은 켜는 비운다
 * - 합은 적은 값을 더한 것이라 표의 수를 더한 것과 같다(피트-인치로 적는 길이는 잰 값을 더해 적는다). 형상이 없거나 두 면을 정할 수 없는 벽은 개수에만 들고 몇 개인지 적는다
 * - 파일에 적힌 수량(Qto_WallBaseQuantities)이 잰 것과 다르면 합의 밑에 「파일」로 함께 적는다. 결정(2026-12-25): 다르다고 보는 차이는 마감표(82차)와 같이 길이 1 mm · 넓이 0.005 m² · 부피 0.0005 m³와 값의 0.2% 가운데 큰 것이다.
 *   벽의 끝을 어디까지로 보는지는 프로그램마다 다르므로, 겹친 데를 뺀 것과 빼지 않은 것 가운데 하나와 맞으면 같은 것으로 본다
 */
import { chainsOf, DIM, spread } from './chains';
import { coordDecimals } from './dxf';
import { isFoot, isRough, sayer } from './footinch';
import { fmtCount, fmtNum } from './format';
import { layCells, widthFor, wrapped, type Cell, type Room } from './joinerysheet';
import type { Paced, PlanCut, PlanLine } from './plancut';
import { widthOf, type Lettering, type TextLine } from './roomtext';
import { uiText } from './screen';
import { AIR_LAYER, type WallSaid } from '../contracts';
import type { WallsFound } from './walljobs';
import { tile } from './wallmarks';
import type { WallItem, WallKind } from './walltypes';

type P2 = [number, number];
type Sign = NonNullable<PlanCut['signs']>[number];
type Key = 'long' | 'gross' | 'net' | 'volume';
const KEYS = ['long', 'gross', 'net', 'volume'] as const;
/** 다르다고 보는 가장 작은 차이(m · m² · m³)와 그 몫 */
const LEAST: Readonly<Record<Key, number>> = { long: 1e-3, gross: 5e-3, net: 5e-3, volume: 5e-4 };
const SHARE = 2e-3;
/** 켜의 합과 형상의 두께가 다르다고 보는 차이(m) */
const OFF = 5e-4;
/** 표의 줄 사이(글자 높이의 비) */
const ROW = 1.75;

/** 표에서 센 것 */
export interface WallCounts {
  kinds: number;
  walls: number;
  /** 파일에 적힌 수량이 다른 벽, 켜의 합이나 적힌 두께가 형상과 다른 종류, 켜의 어느 쪽이 바깥인지 모르는 종류 */
  differs: number;
  off: number;
  unknown: number;
  /** 형상이 없는 벽, 두 면을 정할 수 없어 부피만 잰 벽, 굽거나 꺾인 벽 */
  bare: number;
  blind: number;
  bent: number;
  rough: number;
}
interface Line {
  name: string;
  count: string;
  cells: Partial<Record<Key, string>>;
}

/** 무늬마다의 [기울기(도), 사이(글자 높이의 비)] */
const PATTERNS: readonly (readonly (readonly [deg: number, gap: number])[])[] = [
  [[45, 0.9]],
  [[-45, 0.9]],
  [[45, 1.5], [-45, 1.5]],
  [[90, 0.7]],
  [[60, 0.5]],
  [[-60, 0.5]],
  [[90, 1.6], [45, 1.6]],
  [[30, 0.45]],
  [[45, 0.8], [-45, 0.8]],
  [[90, 0.35]],
  [[90, 1.6], [-45, 1.6]],
  [[-30, 0.45]],
];
/** 네모(왼쪽 아래가 원점, 너비 w와 높이 h)에 deg로 기운 줄들을 gap 사이로 */
function hatch(w: number, h: number, deg: number, gap: number): number[][] {
  const a = (deg * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const at = [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => y! * c - x! * s);
  const [lo, hi] = [at.reduce((m, v) => Math.min(m, v)), at.reduce((m, v) => Math.max(m, v))];
  const out: number[][] = [];
  for (let k = Math.ceil(lo / gap + 0.5) - 0.5; k * gap < hi; k++) {
    // 줄의 한 점에서 네모 안의 구간만
    const [x0, y0] = [-s * k * gap, c * k * gap];
    let [p, q] = [-Infinity, Infinity];
    for (const [d, o, m] of [[c, x0, w], [s, y0, h]] as const) {
      if (Math.abs(d) < 1e-9) continue;
      const [u, v] = [-o / d, (m - o) / d].sort((x, y) => x - y) as P2;
      [p, q] = [Math.max(p, u), Math.min(q, v)];
    }
    if (q - p > 1e-4 * gap) out.push([x0 + c * p, y0 + s * p, x0 + c * q, y0 + s * q]);
  }
  return out;
}

/** DXF에 적는 글자: 1:10에서 2 mm. 켜는 창호보다 얇아 창호표(1:50)보다 크게 본다 */
export const WALL_PEN: Lettering = { size: 0.1, wide: widthOf };

/** 벽 종류표 한 벌. files는 함께 센 겹친 파일들의 이름 */
export class WallBoard {
  readonly counts: WallCounts;
  private readonly k: number;
  private readonly say: (m: number) => string;
  private readonly tones = new Map<string, number>();
  private readonly tables = new Map<WallKind, { floors: Line[]; total: Line; file?: Line; notes: string[] }>();
  constructor(
    private readonly found: WallsFound,
    private readonly unit: { name: string; toMetre: number },
    private readonly files: readonly string[] = [],
  ) {
    const k = (this.k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1);
    const say = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (m) => say([m / k])[0]!;
    const { kinds } = found.survey;
    this.counts = { kinds: kinds.length, walls: 0, differs: 0, off: 0, unknown: 0, bare: 0, blind: 0, bent: 0, rough: 0 };
    for (const kind of kinds) {
      for (const l of kind.layers) if (!l.word && !this.tones.has(l.name)) this.tones.set(l.name, this.tones.size);
      for (const name of kind.materials) if (!this.tones.has(name)) this.tones.set(name, this.tones.size);
      this.tables.set(kind, this.table(kind));
      const { counts: c } = this;
      c.walls += kind.items.length;
      if (kind.order === 'unknown') c.unknown++;
      if (this.odds(kind).length) c.off++;
      const { floors, total } = this.tables.get(kind)!;
      c.rough += [...[kind.thick ?? kind.sum, ...kind.layers.map((l) => l.thick)].map((v) => (v ? this.say(v) : '')), ...[...floors, ...(floors.length > 1 ? [total] : [])].map((l) => l.cells.long ?? '')].filter(isRough).length;
    }
  }
  private amount(key: Key, v: number): string {
    if (key === 'long') return this.say(v);
    const { toSI } = key === 'volume' ? this.found.volume : this.found.area;
    return fmtNum(Number((v / toSI).toPrecision(5)));
  }
  private valueOf({ gauge }: WallItem, key: Key): number | undefined {
    return !gauge ? undefined : key === 'volume' ? gauge.volume : gauge.size?.[key];
  }
  /** 적힌 수량이 잰 것과 다른 것들의 이름 */
  private wrong({ gauge, fact }: WallItem): Key[] {
    return KEYS.filter((key) => {
      const said = fact.said[key];
      const is = !gauge ? [] : key === 'volume' ? [gauge.volume, gauge.whole.volume] : [gauge.size?.[key], gauge.whole[key]].flatMap((v) => v ?? []);
      return said !== undefined && is.length > 0 && !is.some((v) => Math.abs(said - v) <= Math.max(LEAST[key], SHARE * v));
    });
  }
  /** 종류의 층마다의 줄과 합 */
  private table(kind: WallKind): { floors: Line[]; total: Line; file?: Line; notes: string[] } {
    const { counts: c } = this;
    const n = fmtCount;
    const line = (name: string, items: readonly WallItem[]): Line & { raw: Partial<Record<Key, number>> } => {
      const raw: Partial<Record<Key, number>> = {};
      for (const key of KEYS) {
        const list = items.flatMap((i) => this.valueOf(i, key) ?? []);
        if (list.length) raw[key] = list.reduce((s, v) => s + v, 0);
      }
      return { name, count: n(items.length), raw, cells: Object.fromEntries(Object.entries(raw).map(([key, v]) => [key, this.amount(key as Key, v)])) };
    };
    const by = this.found.survey.floors.flatMap(({ key, name }) => ((l) => (l.length ? [line(name, l)] : []))(kind.items.filter((i) => i.floor?.key === key)));
    const none = kind.items.filter((i) => !i.floor);
    if (none.length) by.push(line(uiText('층 없음'), none));
    const total = line(uiText('합계'), kind.items);
    for (const key of KEYS) if (total.raw[key] !== undefined && !(key === 'long' && isFoot(this.k))) total.cells[key] = String(Number(by.reduce((s, l) => s + Number(l.cells[key] ?? 0), 0).toFixed(6)));
    const [bare, blind, bent] = [kind.items.filter((i) => !i.gauge).length, kind.items.filter((i) => i.gauge && !i.gauge.size).length, kind.items.filter((i) => i.gauge?.bent).length];
    const wrong = kind.items.map((i) => this.wrong(i));
    const differs = wrong.filter((l) => l.length).length;
    (c.bare += bare), (c.blind += blind), (c.bent += bent), (c.differs += differs);
    const keys = KEYS.filter((key) => wrong.some((l) => l.includes(key)));
    // 모든 벽에 적혀 있을 때만 더해 견준다
    const file = keys.filter((key) => kind.items.every((i) => i.fact.said[key] !== undefined));
    return {
      floors: by,
      total,
      ...(file.length ? { file: { name: uiText('파일'), count: '', cells: Object.fromEntries(file.map((key) => [key, this.amount(key, kind.items.reduce((s, i) => s + i.fact.said[key]!, 0))])) } } : {}),
      notes: [
        ...(differs ? [uiText(`파일에 적힌 수량이 다른 벽 ${n(differs)}개: ${keys.map((key) => ({ long: 'Length', gross: 'GrossSideArea', net: 'NetSideArea', volume: 'NetVolume' })[key]).join(' · ')}`)] : []),
        ...(bare ? [uiText(`형상이 없어 더하지 않은 벽 ${n(bare)}개`)] : []),
        ...(blind ? [uiText(`두 면을 정할 수 없어 부피만 더한 벽 ${n(blind)}개`)] : []),
        ...(bent ? [uiText(`굽거나 꺾인 벽 ${n(bent)}개: 두께의 가운데를 따라 잼`)] : []),
      ],
    };
  }
  /** 형상의 두께와 다른, 파일에 적힌 두께들 */
  private odds({ thick, sum, items }: WallKind): string[] {
    if (thick === undefined) return [];
    const told = [...new Set(items.flatMap((i) => ((v) => (v !== undefined && Math.abs(v - thick) > OFF ? [this.say(v)] : []))(i.fact.said.thick)))];
    return [...(sum !== undefined && Math.abs(sum - thick) > OFF ? [uiText(`켜의 합 ${this.say(sum)}`)] : []), ...(told.length ? [`Width ${told.join(' · ')}`] : [])];
  }
  /** 칸에 적을 글들(그림과 표 사이) */
  private rows(kind: WallKind): string[] {
    const n = fmtCount;
    const odds = this.odds(kind);
    return [
      kind.type || uiText('타입의 이름 없음'),
      kind.thick !== undefined ? uiText(`두께 ${this.say(kind.thick)}`) : kind.sum !== undefined ? uiText(`켜의 합 ${this.say(kind.sum)}(형상 없음)`) : uiText('두께를 알 수 없음'),
      ...(odds.length ? [uiText(`파일에 적힌 것은 다름: ${odds.join(' · ')}`)] : []),
      ...(kind.order === 'unknown' ? [uiText('어느 쪽이 바깥인지 알 수 없음: 켜는 파일에 적힌 차례')] : kind.order === 'inner' ? [uiText('안벽: 켜는 파일에 적힌 차례')] : []),
      ...(kind.turned ? [uiText(`켜가 그림과 반대로 놓인 벽 ${n(kind.turned)}개`)] : []),
      ...(kind.order === 'out' && kind.within ? [uiText(`안벽으로 쓴 것 ${n(kind.within)}개`)] : []),
      ...this.tables.get(kind)!.notes,
    ];
  }
  /** 표의 머리에 적을 글들 */
  private notes(): string[] {
    const { counts: c, found } = this;
    const n = fmtCount;
    const { kinds, tagged } = found.survey;
    return [
      uiText(`벽 ${n(c.kinds)}종류 ${n(c.walls)}개`),
      uiText(tagged ? '번호: 파일에 적힌 Reference(Pset_WallCommon)입니다.' : '번호: 이 앱이 매겼습니다. 파일의 Reference는 없거나, 종류마다 하나가 아니거나, 도면에 적기에 깁니다.'),
      ...(kinds.some((k) => k.layers.length) ? [uiText('켜: 파일에 적힌 재질과 두께입니다. 「바깥」이라고 적은 그림은 위가 건물의 바깥입니다.')] : []),
      uiText('길이와 넓이: 형상을 두께의 가운데에서 본 것입니다. 끝이 다른 벽 속에 묻혔으면 그 벽의 면까지이고, 두 벽의 끝이 서로 묻힌 귀는 두꺼운 벽(같으면 먼저 적힌 벽)에만 셉니다. 가운데 선에서 만나는 벽은 가운데 선까지입니다.'),
      uiText('넓이는 벽에 뚫린 개구부(문·창·통로)를 빼지 않은 것과 모두 뺀 것이고, 부피는 뺀 것입니다. 겹친 자리의 부피는 한 번만 셉니다.'),
      ...(this.files.length ? [`${uiText('함께 센 겹친 파일:')} ${this.files.join(' · ')}`] : []),
    ];
  }
  private title(key: 'floor' | 'count' | Key): string {
    const { area, volume } = this.found;
    const long = isFoot(this.k) ? 'ft-in' : this.unit.name;
    return { floor: uiText('층'), count: uiText('개수'), long: `${uiText('길이')} (${long})`, gross: `${uiText('벽 넓이')} (${area.symbol})`, net: `${uiText('개구부를 뺀 넓이')} (${area.symbol})`, volume: `${uiText('부피')} (${volume.symbol})` }[key];
  }

  /** DXF 한 장의 너비(m) */
  width(pen: Lettering): number {
    return widthFor(this.cells(pen), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen), { id: this.found.survey.kinds[0]!.items[0]!.id, layer: 'IfcWall', notes: this.notes() }, this.k, pen, room);
  }

  private cells(pen: Lettering): Cell[] {
    const t = DIM * pen.size;
    const pad = 0.6 * t;
    const wide = (s: string): number => pen.wide(s) * t;
    return this.found.survey.kinds.map((kind): Cell => {
      const { id } = kind.items[0]!;
      const table = this.tables.get(kind)!;
      // 표의 칸: 이름은 왼쪽, 수는 오른쪽에 맞춘다
      const keys = (['floor', 'count', ...KEYS] as const).filter((key) => key === 'floor' || key === 'count' || table.total.cells[key] !== undefined);
      const lines = [...table.floors, ...(table.floors.length > 1 ? [table.total] : []), ...(table.file ? [table.file] : [])];
      const word = (l: Line, key: (typeof keys)[number]): string => (key === 'floor' ? l.name : key === 'count' ? l.count : (l.cells[key] ?? ''));
      const heads = keys.map((key) => wrapped(this.title(key), 7, pen.wide));
      const widths = keys.map((key, i) => [...heads[i]!, ...lines.map((l) => word(l, key))].reduce((m, s) => Math.max(m, wide(s)), 0) + 1.2 * t);
      const full = widths.reduce((s, w) => s + w, 0);
      const headRows = heads.reduce((m, l) => Math.max(m, l.length), 1);
      const tableHigh = ((headRows + lines.length) * ROW + 0.6) * t;

      // 그림: 켜를 적힌 두께대로 쌓은 띠와, 오른쪽에 켜마다의 글
      const layers = kind.layers.length ? kind.layers.map((l) => ({ ...l, text: `${l.word ? uiText(l.name) : l.name} ${l.thick ? this.say(l.thick) : uiText('(막)')}` })) : (kind.thick ?? 0) > 0 ? [{ name: kind.materials.length === 1 ? kind.materials[0]! : '', thick: kind.thick!, text: kind.materials.length ? kind.materials.join(' + ') : uiText('재질이 적혀 있지 않음') }] : [];
      const high = layers.reduce((s, l) => s + (l.thick > 0 ? l.thick : 0), 0);
      const strip = 11 * t;
      const say = layers.map((l) => wrapped(l.text, 20, pen.wide));
      /** 글마다의 높이와, 띠의 밑에서 잰 글의 가운데: 켜의 가운데에 맞추고 서로 겹치면 벌린다(아래 것부터) */
      const tall = say.map((l) => (l.length * 1.5 + 0.3) * t);
      const mids = ((): number[] => {
        const from = layers.map((_, i) => layers.slice(i + 1).reduce((s, l) => s + Math.max(0, l.thick || 0), 0) + Math.max(0, layers[i]!.thick || 0) / 2).reverse();
        const step = [...tall].reverse();
        const off = step.map((_, i) => step.slice(0, i).reduce((s, h) => s + h, 0) + step[i]! / 2);
        return spread(from.map((v, i) => v - off[i]!), 0).map((v, i) => v + off[i]!).reverse();
      })();
      const out = kind.order === 'out' ? [uiText('바깥'), uiText('안')] : null;
      const chain = high ? chainsOf({ n: [-1, 0], u: [0, 1] }, [{ t: 0, w: 0 }, { t: high, w: 0 }], () => [this.say(high)], pen) : null;
      const left = chain ? chain.depth : 0;
      const [below, over] = high ? [Math.max(out ? 1.6 * t : 0, tall[tall.length - 1]! / 2 - mids[mids.length - 1]!, -(chain?.lo ?? 0)), Math.max(out ? 1.6 * t : 0, mids[0]! + tall[0]! / 2 - high, (chain?.hi ?? 0) - high)] : [0, 0];
      const listWide = say.flat().reduce((m, s) => Math.max(m, wide(s)), 0);
      const picture = high ? left + strip + 2.6 * t + listWide : 0;

      const mark = wide(kind.mark);
      const count = uiText(`모두 ${fmtCount(kind.items.length)}개`);
      const most = Math.max(picture + 2 * pad, full + 2 * pad, 26 * t, mark + 3 * t + wide(count) + 3 * pad);
      const rows = this.rows(kind).flatMap((r) => wrapped(r, (most - 2 * pad) / t, pen.wide));
      return {
        w: most,
        head: 2.4 * t,
        tall: high ? high + below + over + 2 * pad : 0,
        drop: below + pad,
        foot: rows.length * 1.6 * t + tableHigh + 2 * pad,
        marked: false,
        put: (sheet, x, top, base, floor, low) => {
          const sign: Sign = { id, layer: 'IfcWall', lines: [], texts: [] };
          const line = (...p: P2[]): void => void sign.lines.push({ points: p.flat(), closed: false });
          const text = (s: string, at: number, y: number): void => void sign.texts.push({ text: s, x: at + wide(s) / 2, y, height: t, width: wide(s), left: true });
          sign.lines.push({ points: [x, low, x + most, low, x + most, top, x, top], closed: true });
          const cut = top - 2.4 * t;
          line([x, cut], [x + most, cut]);
          if (floor < cut - 1e-9) line([x, floor], [x + most, floor]);
          sign.lines.push(tile(x + pad + mark / 2 + 0.8 * t, cut + 1.2 * t, mark, t));
          text(kind.mark, x + pad + 0.8 * t, cut + 1.2 * t);
          text(count, x + most - pad - wide(count), cut + 1.2 * t);
          rows.forEach((r, i) => text(r, x + pad, floor - pad / 2 - (0.8 + 1.6 * i) * t));
          // 표
          let y = floor - pad - rows.length * 1.6 * t;
          const edges = widths.reduce((l, w) => [...l, l[l.length - 1]! + w], [x + pad]);
          line([x + pad, y], [x + pad + full, y]);
          y -= 0.2 * t;
          heads.forEach((l, i) => l.forEach((s, j) => text(s, i ? edges[i + 1]! - 0.6 * t - wide(s) : edges[0]! + 0.1 * t, y - (0.5 + j) * ROW * t)));
          y -= headRows * ROW * t;
          line([x + pad, y], [x + pad + full, y]);
          lines.forEach((l, k) => {
            if (l === table.total) line([x + pad, y], [x + pad + full, y]);
            keys.forEach((key, i) => ((s) => s && text(s, i ? edges[i + 1]! - 0.6 * t - wide(s) : edges[0]! + 0.1 * t, y - (ROW / 2) * t))(word(l, key)));
            y -= ROW * t;
            if (k === lines.length - 1) line([x + pad, y - 0.1 * t], [x + pad + full, y - 0.1 * t]);
          });
          sheet.signs!.push(sign);
          if (!high || !chain) return;
          // 그림: base가 띠의 밑이다
          const from = x + pad + left;
          const box = (y0: number, y1: number): PlanLine => ({ points: [from, y0, from + strip, y0, from + strip, y1, from, y1], closed: true });
          sheet.elements.push({ id, layer: 'IfcWall', lines: [box(base, base + high)] });
          const art: Sign = { id, layer: 'IfcWall', lines: [], texts: [] };
          let at = base + high;
          layers.forEach((l, i) => {
            const thick = l.thick > 0 ? l.thick : 0;
            const tone = this.tones.get(l.name);
            if (thick && tone !== undefined && !('word' in l && l.word && l.name === AIR_LAYER))
              for (const [deg, gap] of PATTERNS[tone % PATTERNS.length]!) for (const p of hatch(strip, thick, deg, gap * t)) art.lines.push({ points: p.map((v, k) => v + (k % 2 ? at - thick : from)), closed: false });
            if (i) art.lines.push({ points: [from, at, from + strip, at], closed: false });
            const own = say[i]!;
            const mid = base + mids[i]!;
            // 켜의 가운데에서 글로
            art.lines.push({ points: [from + strip, at - thick / 2, from + strip + 1.6 * t, mid, from + strip + 2.2 * t, mid], closed: false });
            own.forEach((s, j) => art.texts.push({ text: s, x: from + strip + 2.6 * t + wide(s) / 2, y: mid + (own.length / 2 - 0.5 - j) * 1.5 * t, height: t, width: wide(s), left: true }));
            at -= thick;
          });
          out?.forEach((s, i) => art.texts.push({ text: s, x: from + strip / 2, y: i ? base - 0.9 * t : base + high + 0.9 * t, height: t, width: wide(s) } as TextLine));
          sheet.signs!.push(art);
          const dims: Sign = { id, layer: 'IfcWall', lines: [], texts: [] };
          chain.draw(0, false, (...p) => void dims.lines.push({ points: p.flatMap(([px, py]) => [px + from, py + base]), closed: false }), (l) => void dims.texts.push({ ...l, x: l.x + from, y: l.y + base }));
          sheet.tags!.push(dims);
        },
      };
    });
  }

  /** CSV의 줄들: 머리, 종류마다 켜의 줄들과 층마다의 줄과 합. 수는 단위를 뺀 수로 적는다 */
  csv(): (string | number | null)[][] {
    const { found, k } = this;
    const { area, volume } = found;
    const long = isFoot(k) ? 'ft' : this.unit.name;
    const u = uiText;
    const len = (v: number | undefined): number | null => (v === undefined || !Number.isFinite(v) ? null : Number((v / k).toFixed(Math.max(0, coordDecimals(k) - 1))));
    const size = (key: Key, v: number | undefined): number | null => (v === undefined ? null : key === 'long' ? len(v) : Number((v / (key === 'volume' ? volume : area).toSI).toPrecision(5)));
    const said = KEYS.filter((key) => found.survey.kinds.some((x) => x.items.some((i) => i.fact.said[key as keyof WallSaid] !== undefined)));
    const names = { long: 'Length', gross: 'GrossSideArea', net: 'NetSideArea', volume: 'NetVolume' } as const;
    const symbol = { long, gross: area.symbol, net: area.symbol, volume: volume.symbol } as const;
    const head = [u('구분'), u('번호'), u('타입의 이름'), `${u('두께')} (${long})`, u('켜의 차례'), u('켜의 재질'), `${u('켜의 두께')} (${long})`, u('층'), u('개수'), ...KEYS.map((key) => ({ long: `${u('길이')} (${long})`, gross: `${u('벽 넓이')} (${area.symbol})`, net: `${u('개구부를 뺀 넓이')} (${area.symbol})`, volume: `${u('부피')} (${volume.symbol})` })[key]), ...said.map((key) => `${u('파일')} ${names[key]} (${symbol[key]})`), u('비고')];
    const out: (string | number | null)[][] = [head];
    for (const kind of found.survey.kinds) {
      const lead = [kind.mark, kind.type, len(kind.thick ?? kind.sum)] as const;
      const blank = [...KEYS, ...said].map(() => null);
      const rows: readonly { name: string; thick: number; word?: true }[] = kind.layers.length ? kind.layers : kind.materials.map((name) => ({ name, thick: NaN }));
      rows.forEach((l, i) => out.push([u('켜'), ...lead, i + 1, l.word ? u(l.name) : l.name, len(l.thick), '', null, ...blank, i ? '' : kind.order === 'out' ? u('바깥에서 안으로') : kind.order === 'one' ? '' : u(kind.order === 'inner' ? '안벽: 켜는 파일에 적힌 차례' : '어느 쪽이 바깥인지 알 수 없음: 켜는 파일에 적힌 차례')]));
      const sums = (items: readonly WallItem[]): (number | null)[] => [
        ...KEYS.map((key) => ((l) => (l.length ? size(key, l.reduce((s, v) => s + v, 0)) : null))(items.flatMap((i) => this.valueOf(i, key) ?? []))),
        ...said.map((key) => ((l) => (l.length ? size(key, l.reduce((s, v) => s + v, 0)) : null))(items.flatMap((i) => i.fact.said[key] ?? []))),
      ];
      for (const { key, name } of [...found.survey.floors, { key: '', name: u('층 없음') }]) {
        const items = kind.items.filter((i) => (i.floor?.key ?? '') === key);
        if (items.length) out.push([u('층'), ...lead, null, '', null, name, items.length, ...sums(items), '']);
      }
      const own = this.tables.get(kind)!;
      const odds = this.odds(kind);
      out.push([u('합계'), ...lead, null, '', null, '', kind.items.length, ...sums(kind.items).map((v, i) => (i < KEYS.length && v !== null && !(i === 0 && isFoot(k)) ? Number(own.total.cells[KEYS[i]!]!.replace(/[^\d.eE+-]/g, '')) : v)), [...(odds.length ? [u(`파일에 적힌 것은 다름: ${odds.join(' · ')}`)] : []), ...own.notes].join(' · ')]);
    }
    return out;
  }
}
