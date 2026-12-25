/**
 * 벽 종류표(83차, 순수 — DOM 없음): 벽의 종류마다 번호 · 두께 · 수평으로 자른 그림(켜마다 다른 무늬) · 켜의 재질과 두께 · 층마다의 개수와 길이와 넓이와 부피를 한 칸에 적는다.
 * 재는 것은 wallgauge.ts, 묶고 번호를 매기는 것은 walltypes.ts, 켜의 그림은 layerart.ts, 칸을 늘어놓는 것은 joinerysheet.ts layCells, DXF는 dxf.ts, CSV는 csv.ts.
 *
 * - 그림은 파일에 적힌 켜를 적힌 두께대로 쌓은 것이다. 위가 바깥이고(바깥을 아는 종류만), 모든 칸이 같은 축척이다. 형상의 두께가 켜의 합과 다르면 둘 다 적는다
 * - 합은 적은 값을 더한 것이라 표의 수를 더한 것과 같다(피트-인치로 적는 길이는 잰 값을 더해 적는다). 형상이 없거나 두 면을 정할 수 없는 벽은 개수에만 들고 몇 개인지 적는다
 * - 파일에 적힌 수량(Qto_WallBaseQuantities)이 잰 것과 다르면 합의 밑에 「파일」로 함께 적는다. 결정(2026-12-25): 다르다고 보는 차이는 마감표(82차)와 같이 길이 1 mm · 넓이 0.005 m² · 부피 0.0005 m³와 값의 0.2% 가운데 큰 것이다.
 *   벽의 끝을 어디까지로 보는지는 프로그램마다 다르므로, 겹친 데를 뺀 것과 빼지 않은 것 가운데 하나와 맞으면 같은 것으로 본다
 */
import { coordDecimals } from './dxf';
import { isFoot, isRough, lengthNumber, sayer } from './footinch';
import { fmtCount, fmtNum } from './format';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell } from './kindcell';
import { LayerArt } from './layerart';
import type { Paced, PlanCut } from './plancut';
import { widthOf, type Lettering } from './roomtext';
import { uiText } from './screen';
import type { WallSaid } from '../contracts';
import type { WallsFound } from './walljobs';
import { tile } from './wallmarks';
import type { WallItem, WallKind } from './walltypes';

type Key = 'long' | 'gross' | 'net' | 'volume';
const KEYS = ['long', 'gross', 'net', 'volume'] as const;
/** 다르다고 보는 가장 작은 차이(m · m² · m³)와 그 몫 */
const LEAST: Readonly<Record<Key, number>> = { long: 1e-3, gross: 5e-3, net: 5e-3, volume: 5e-4 };
const SHARE = 2e-3;
/** 켜의 합과 형상의 두께가 다르다고 보는 차이(m) */
const OFF = 5e-4;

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

/** DXF에 적는 글자: 1:10에서 2 mm. 켜는 창호보다 얇아 창호표(1:50)보다 크게 본다 */
export const WALL_PEN: Lettering = { size: 0.1, wide: widthOf };

/** 벽 종류표 한 벌. files는 함께 센 겹친 파일들의 이름 */
export class WallBoard {
  readonly counts: WallCounts;
  private readonly k: number;
  private readonly say: (m: number) => string;
  private readonly pictures: LayerArt;
  private readonly tables = new Map<WallKind, { floors: Line[]; total: Line; file?: Line; notes: string[] }>();
  constructor(
    private readonly found: WallsFound,
    private readonly unit: { name: string; toMetre: number },
    private readonly files: readonly string[] = [],
  ) {
    const k = (this.k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1);
    const say = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (m) => say([m / k])[0]!;
    this.pictures = new LayerArt(this.say);
    const { kinds } = found.survey;
    this.counts = { kinds: kinds.length, walls: 0, differs: 0, off: 0, unknown: 0, bare: 0, blind: 0, bent: 0, rough: 0 };
    for (const kind of kinds) {
      this.pictures.note(kind);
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
    return this.found.survey.kinds.map((kind): Cell => {
      const { id } = kind.items[0]!;
      const table = this.tables.get(kind)!;
      // 표의 칸: 이름은 왼쪽, 수는 오른쪽에 맞춘다
      const keys = (['floor', 'count', ...KEYS] as const).filter((key) => key === 'floor' || key === 'count' || table.total.cells[key] !== undefined);
      const lines = [...table.floors, ...(table.floors.length > 1 ? [table.total] : []), ...(table.file ? [table.file] : [])];
      const word = (l: Line, key: (typeof keys)[number]): string => (key === 'floor' ? l.name : key === 'count' ? l.count : (l.cells[key] ?? ''));

      return kindCell(
        {
          id,
          layer: 'IfcWall',
          mark: kind.mark,
          plate: tile,
          count: uiText(`모두 ${fmtCount(kind.items.length)}개`),
          rows: this.rows(kind),
          heads: keys.map((key) => this.title(key)),
          lines: lines.map((l) => ({ words: keys.map((key) => word(l, key)), ...(l === table.total ? { line: true } : {}) })),
          art: this.pictures.art(id, 'IfcWall', kind, kind.order === 'out' ? [uiText('바깥'), uiText('안')] : null, pen),
        },
        pen,
      );
    });
  }

  /** CSV의 줄들: 머리, 종류마다 켜의 줄들과 층마다의 줄과 합. 수는 단위를 뺀 수로 적는다 */
  csv(): (string | number | null)[][] {
    const { found, k } = this;
    const { area, volume } = found;
    const long = isFoot(k) ? 'ft' : this.unit.name;
    const u = uiText;
    const len = (v: number | undefined): number | null => (v === undefined || !Number.isFinite(v) ? null : lengthNumber(v / k, k, Math.max(0, coordDecimals(k) - 1)));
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
