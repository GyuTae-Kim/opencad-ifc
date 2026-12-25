/**
 * 바닥 · 지붕 · 천장 종류표(88차, 순수 — DOM 없음): 종류마다 번호 · 두께 · 켜를 쌓은 그림과 재질 · 층마다의 개수와 넓이와 부피를 한 칸에 적는다.
 * 재는 것은 deckgauge.ts, 묶고 번호를 매기는 것은 decktypes.ts, 켜의 그림은 layerart.ts, 칸은 kindcell.ts, 칸을 늘어놓는 것은 joinerysheet.ts layCells, DXF는 dxf.ts, CSV는 csv.ts.
 *
 * - 그림은 세로로 자른 것이다. 켜를 적힌 두께대로 쌓고, 어느 쪽이 위인지 아는 종류만 「위」와 「아래」를 적는다. 모든 칸이 같은 축척이다. 형상의 두께가 켜의 합과 다르면 둘 다 적는다
 * - 넓이는 면을 따라 잰 것이다. 기운 것이 든 종류에는 비탈을 따라 잰 것이라고 적고, 위에서 본 넓이(개구부를 빼지 않은 것 — 명세의 ProjectedArea와 같은 뜻)를 함께 적는다
 * - 합은 적은 값을 더한 것이라 표의 수를 더한 것과 같다. 형상이 없는 것은 개수에만, 닫혀 있지 않은 것은 개수와 넓이에만 들고 몇 개인지 적는다. 판끼리 겹쳐 두 번 더해진 부피는 표의 머리에 따로 적는다
 * - 파일에 적힌 수량이 잰 것과 다르면 말한다. 다르다고 보는 차이는 벽 종류표(83차)와 같이 넓이 0.005 m² · 부피 0.0005 m³와 값의 0.2% 가운데 큰 것이다
 */
import type { DeckSaid } from '../contracts';
import { AREA, SHARE, type DecksFound } from './deckjobs';
import { slab } from './deckmarks';
import { ROLES, type DeckIn, type DeckKind } from './decktypes';
import { coordDecimals } from './dxf';
import { isFoot, isRough, lengthNumber, sayer } from './footinch';
import { fmtCount, fmtNum } from './format';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell } from './kindcell';
import { LayerArt } from './layerart';
import type { Paced, PlanCut } from './plancut';
import { widthOf, type Lettering } from './roomtext';
import { uiText } from './screen';

type Key = 'gross' | 'net' | 'plan' | 'volume';
const KEYS = ['gross', 'net', 'plan', 'volume'] as const;
const NAMES: Readonly<Record<Key, string>> = { gross: 'GrossArea', net: 'NetArea', plan: 'ProjectedArea', volume: 'NetVolume' };
const CUBE = 5e-4;
/** 켜의 합과 형상의 두께가 다르다고 보는 차이(m) */
const OFF = 5e-4;

/** 표에서 센 것 */
export interface DeckCounts {
  /** 갈래마다의 종류의 수와 개수: 바닥 · 지붕 · 천장 */
  kinds: [number, number, number];
  items: [number, number, number];
  /** 파일에 적힌 수량이 다른 것, 켜의 합이나 적힌 두께가 형상과 다른 종류, 켜의 어느 쪽이 위인지 모르는 종류 */
  differs: number;
  off: number;
  unknown: number;
  /** 형상이 없는 것, 부피를 재지 못한 것, 꺾이거나 굽은 것, 두께가 고르지 않은 것, 기운 것 */
  bare: number;
  open: number;
  bent: number;
  uneven: number;
  sloped: number;
  rough: number;
}
interface Line {
  name: string;
  count: string;
  cells: Partial<Record<Key, string>>;
}
interface Table {
  floors: Line[];
  total: Line;
  file?: Line;
  keys: readonly Key[];
  notes: string[];
}

/** DXF에 적는 글자: 1:10에서 2 mm(벽 종류표와 같다) */
export const DECK_PEN: Lettering = { size: 0.1, wide: widthOf };
const layerOf = (k: DeckKind): string => k.items[0]!.fact.cls;
const degrees = (v: number): string => `${Number(v.toFixed(1))}°`;

/** 바닥 · 지붕 · 천장 종류표 한 벌. files는 함께 센 겹친 파일들의 이름 */
export class DeckBoard {
  readonly counts: DeckCounts;
  private readonly k: number;
  private readonly say: (m: number) => string;
  private readonly pictures: LayerArt;
  private readonly tables = new Map<DeckKind, Table>();
  constructor(
    private readonly found: DecksFound,
    private readonly unit: { name: string; toMetre: number },
    private readonly files: readonly string[] = [],
  ) {
    const k = (this.k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1);
    const say = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (m) => say([m / k])[0]!;
    this.pictures = new LayerArt(this.say);
    const c: DeckCounts = (this.counts = { kinds: [0, 0, 0], items: [0, 0, 0], differs: 0, off: 0, unknown: 0, bare: 0, open: 0, bent: 0, uneven: 0, sloped: 0, rough: 0 });
    for (const kind of found.survey.kinds) {
      this.pictures.note(kind);
      this.tables.set(kind, this.table(kind));
      const at = ROLES.indexOf(kind.role);
      c.kinds[at]!++;
      c.items[at]! += kind.items.length;
      if (kind.order === 'unknown') c.unknown++;
      if (this.odds(kind).length) c.off++;
      c.rough += [kind.thick ?? kind.sum, ...(kind.range ?? []), ...kind.layers.map((l) => l.thick)].filter((v) => v && isRough(this.say(v))).length;
    }
  }
  private amount(key: Key, v: number): string {
    return fmtNum(Number((v / (key === 'volume' ? this.found.volume : this.found.area).toSI).toPrecision(5)));
  }
  /** 적힌 수량이 잰 것과 다른 것들의 이름 */
  private wrong({ shape, fact }: DeckIn): Key[] {
    return KEYS.filter((key) => {
      const [said, is] = [fact.said[key], shape[key]];
      return said !== undefined && is !== undefined && Math.abs(said - is) > Math.max(key === 'volume' ? CUBE : AREA, SHARE * is);
    });
  }
  /** 종류의 층마다의 줄과 합 */
  private table(kind: DeckKind): Table {
    const { counts: c } = this;
    const n = fmtCount;
    const tilted = kind.items.some((i) => i.shape.slope);
    const keys = KEYS.filter((key) => (key !== 'plan' || tilted) && kind.items.some((i) => i.shape[key] !== undefined));
    const line = (name: string, items: readonly DeckIn[]): Line => ({
      name,
      count: n(items.length),
      cells: Object.fromEntries(keys.flatMap((key) => ((l) => (l.length ? [[key, this.amount(key, l.reduce((s, v) => s + v, 0))]] : []))(items.flatMap((i) => i.shape[key] ?? [])))),
    });
    const by = this.found.survey.floors.flatMap(({ key, name }) => ((l) => (l.length ? [line(name, l)] : []))(kind.items.filter((i) => i.floor?.key === key)));
    const none = kind.items.filter((i) => !i.floor);
    if (none.length) by.push(line(uiText('층 없음'), none));
    const total = line(uiText('합계'), kind.items);
    for (const key of keys) total.cells[key] = String(Number(by.reduce((s, l) => s + Number(l.cells[key] ?? 0), 0).toFixed(9)));
    const count = (want: (i: DeckIn) => unknown): number => kind.items.filter(want).length;
    const [bare, open, bent, uneven, hollow, sloped] = [count((i) => i.shape.why), count((i) => !i.shape.why && i.shape.volume === undefined), count((i) => i.shape.bent), count((i) => i.shape.range), count((i) => i.shape.hollow), count((i) => i.shape.slope)];
    const wrong = kind.items.map((i) => this.wrong(i));
    const differs = wrong.filter((l) => l.length).length;
    (c.bare += bare), (c.open += open), (c.bent += bent), (c.uneven += uneven), (c.sloped += sloped), (c.differs += differs);
    const odd = KEYS.filter((key) => wrong.some((l) => l.includes(key)));
    // 모두에 적혀 있을 때만 더해 견준다
    const file = odd.filter((key) => keys.includes(key) && kind.items.every((i) => i.fact.said[key] !== undefined));
    return {
      floors: by,
      total,
      keys,
      ...(file.length ? { file: { name: uiText('파일'), count: '', cells: Object.fromEntries(file.map((key) => [key, this.amount(key, kind.items.reduce((s, i) => s + i.fact.said[key]!, 0))])) } } : {}),
      notes: [
        ...(differs ? [uiText(`파일의 수량과 다른 것 ${n(differs)}개: ${odd.map((key) => NAMES[key]).join(' · ')}`)] : []),
        ...(bent ? [uiText(`꺾이거나 굽은 것 ${n(bent)}개: 두께의 가운데를 따라 편 넓이`)] : []),
        ...(hollow ? [uiText(`속이 비거나 파낸 데가 있는 것 ${n(hollow)}개: 부피가 넓이 × 두께와 다름`)] : []),
        ...(open ? [uiText(`닫혀 있지 않거나 입체끼리 겹쳐 넓이만 잰 것 ${n(open)}개`)] : []),
        ...(bare ? [uiText(`형상이 없어 더하지 않은 것 ${n(bare)}개`)] : []),
      ],
    };
  }
  /** 형상의 두께와 다른, 파일에 적힌 두께들 */
  private odds({ thick, range, sum, items }: DeckKind): string[] {
    const near = (v: number): boolean => (range ? v > range[0] - OFF && v < range[1] + OFF : thick === undefined || Math.abs(v - thick) <= OFF);
    const told = [...new Set(items.flatMap((i) => ((v) => (v !== undefined && !near(v) ? [this.say(v)] : []))(i.fact.said.thick)))];
    return [...(sum !== undefined && !near(sum) ? [uiText(`켜의 합 ${this.say(sum)}`)] : []), ...(told.length ? [`Width ${told.join(' · ')}`] : [])];
  }
  private thickText({ thick, range, sum }: DeckKind): string {
    if (range) return uiText(`두께 ${this.say(range[0])} ~ ${this.say(range[1])}(고르지 않음)`);
    return thick !== undefined ? uiText(`두께 ${this.say(thick)}`) : sum !== undefined ? uiText(`켜의 합 ${this.say(sum)}(형상에서 재지 못함)`) : uiText('두께를 알 수 없음');
  }
  private slopeText({ items }: DeckKind): string[] {
    const list = items.flatMap((i) => (i.shape.slope ? [i.shape.slope] : []));
    if (!list.length) return [];
    const [a, b] = [degrees(list.reduce((m, s) => Math.min(m, s[0]), 90)), degrees(list.reduce((m, s) => Math.max(m, s[1]), 0))];
    return [uiText(`기울기 ${a === b ? a : `${a} ~ ${b}`}`)];
  }
  /** 칸에 적을 글들(그림과 표 사이) */
  private rows(kind: DeckKind): string[] {
    const odds = this.odds(kind);
    return [
      kind.type || uiText('타입의 이름 없음'),
      ...(kind.skin && kind.role !== 'ceiling' ? [uiText('판 위에 따로 그린 마감(IfcCovering)')] : []),
      this.thickText(kind),
      ...(odds.length ? [uiText(`파일에 적힌 것은 다름: ${odds.join(' · ')}`)] : []),
      ...this.slopeText(kind),
      // 켜도 고른 두께도 없으면 그림이 없어 재질을 적을 데가 여기뿐이다
      ...(kind.layers.length || kind.thick !== undefined ? [] : [kind.materials.length ? kind.materials.join(' + ') : uiText('재질이 적혀 있지 않음')]),
      ...(kind.order === 'unknown' ? [uiText('어느 쪽이 위인지 알 수 없음: 켜는 파일에 적힌 차례')] : []),
      ...(kind.turned ? [uiText(`켜가 그림과 반대로 놓인 것 ${fmtCount(kind.turned)}개`)] : []),
      ...this.tables.get(kind)!.notes,
    ];
  }
  /** 표의 머리에 적을 글들 */
  private notes(): string[] {
    const { counts: c, found } = this;
    const n = fmtCount;
    const { kinds, tagged } = found.survey;
    const words = { floor: '바닥', roof: '지붕', ceiling: '천장' } as const;
    const [own, made] = [true, false].map((want) => ROLES.filter((r) => tagged[r] === want).map((r) => uiText(words[r])));
    const lap = Number((found.lap / found.volume.toSI).toPrecision(2));
    return [
      uiText(`바닥 ${n(c.kinds[0])}종류 ${n(c.items[0])}개, 지붕 ${n(c.kinds[1])}종류 ${n(c.items[1])}개, 천장 ${n(c.kinds[2])}종류 ${n(c.items[2])}개`),
      ...(own!.length ? [`${uiText('번호가 파일에 적힌 Reference인 것:')} ${own!.join(' · ')}`] : []),
      ...(made!.length ? [`${uiText('번호를 이 앱이 두꺼운 것부터 매긴 것(파일의 Reference는 없거나, 종류마다 하나가 아니거나, 도면에 적기에 깁니다):')} ${made!.join(' · ')}`] : []),
      ...(kinds.some((k) => k.layers.length) ? [uiText('켜: 파일에 적힌 재질과 두께입니다. 「위」라고 적은 그림은 위가 위쪽입니다.')] : []),
      uiText('넓이: 면을 따라 잰 것입니다. 두께가 고르면 두께의 가운데에서, 고르지 않으면 윗면에서 잽니다. 처음 것은 개구부를 빼지 않은 것이고 다음 것은 뺀 것입니다.'),
      ...(c.sloped ? [uiText('위에서 본 넓이: 기운 면을 바로 위에서 내려다본 넓이이고, 개구부를 빼지 않은 것입니다.')] : []),
      uiText('부피: 개구부와 파낸 데를 뺀 것입니다.'),
      uiText('구조 바닥판과 그 위의 마감을 따로 그린 파일에서는 저마다 다른 종류로 셉니다. 두 종류의 넓이를 더하면 같은 자리를 두 번 셉니다.'),
      ...(lap > 0 ? [uiText(`판끼리 서로 겹친 데는 빼지 않았습니다. 두 번 더해진 부피는 모두 약 ${fmtNum(lap)} ${found.volume.symbol}입니다.`)] : []),
      ...(this.files.length ? [`${uiText('함께 센 겹친 파일:')} ${this.files.join(' · ')}`] : []),
    ];
  }
  private title(key: 'floor' | 'count' | Key, tilted = false): string {
    const { area, volume } = this.found;
    return { floor: uiText('층'), count: uiText('개수'), gross: `${uiText(tilted ? '비탈을 따라 잰 넓이' : '넓이')} (${area.symbol})`, net: `${uiText('개구부를 뺀 넓이')} (${area.symbol})`, plan: `${uiText('위에서 본 넓이')} (${area.symbol})`, volume: `${uiText('부피')} (${volume.symbol})` }[key];
  }

  /** DXF 한 장의 너비(m) */
  width(pen: Lettering): number {
    return widthFor(this.cells(pen), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    const [first] = this.found.survey.kinds;
    return layCells(this.cells(pen), { id: first!.items[0]!.id, layer: layerOf(first!), notes: this.notes() }, this.k, pen, room);
  }

  private cells(pen: Lettering): Cell[] {
    return this.found.survey.kinds.map((kind): Cell => {
      const [{ id }, layer, table] = [kind.items[0]!, layerOf(kind), this.tables.get(kind)!];
      const keys = ['floor', 'count', ...table.keys] as const;
      const lines = [...table.floors, ...(table.floors.length > 1 ? [table.total] : []), ...(table.file ? [table.file] : [])];
      const word = (l: Line, key: (typeof keys)[number]): string => (key === 'floor' ? l.name : key === 'count' ? l.count : (l.cells[key] ?? ''));
      return kindCell(
        {
          id,
          layer,
          mark: kind.mark,
          plate: slab,
          count: uiText(`모두 ${fmtCount(kind.items.length)}개`),
          rows: this.rows(kind),
          whole: this.thickText(kind),
          // 두 넓이를 함께 적는 칸에서는 어느 것인지 이름으로 가른다
          heads: keys.map((key) => this.title(key, table.keys.includes('plan'))),
          lines: lines.map((l) => ({ words: keys.map((key) => word(l, key)), ...(l === table.total ? { line: true } : {}) })),
          art: this.pictures.art(id, layer, kind, kind.order === 'down' ? [uiText('위'), uiText('아래')] : null, pen),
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
    const size = (key: Key, v: number): number => Number((v / (key === 'volume' ? volume : area).toSI).toPrecision(5));
    const said = KEYS.filter((key) => found.survey.kinds.some((x) => x.items.some((i) => i.fact.said[key as keyof DeckSaid] !== undefined)));
    const symbol = (key: Key): string => (key === 'volume' ? volume : area).symbol;
    const head = [u('구분'), u('갈래'), u('번호'), u('타입의 이름'), `${u('두께')} (${long})`, `${u('가장 얇은 데')} (${long})`, `${u('기울기')} (°)`, u('켜의 차례'), u('켜의 재질'), `${u('켜의 두께')} (${long})`, u('층'), u('개수'), ...KEYS.map((key) => this.title(key)), ...said.map((key) => `${u('파일')} ${NAMES[key]} (${symbol(key)})`), u('비고')];
    const out: (string | number | null)[][] = [head];
    const words = { floor: '바닥', roof: '지붕', ceiling: '천장' } as const;
    for (const kind of found.survey.kinds) {
      const slopes = kind.items.flatMap((i) => i.shape.slope ?? []);
      const lead = [u(words[kind.role]), kind.mark, kind.type, len(kind.range?.[1] ?? kind.thick ?? kind.sum), len(kind.range?.[0]), slopes.length ? Number(slopes.reduce((m, v) => Math.max(m, v), 0).toFixed(1)) : null] as const;
      const blank = [...KEYS, ...said].map(() => null);
      const rows: readonly { name: string; thick: number; word?: true }[] = kind.layers.length ? kind.layers : kind.materials.map((name) => ({ name, thick: NaN }));
      rows.forEach((l, i) => out.push([u('켜'), ...lead, i + 1, l.word ? u(l.name) : l.name, len(l.thick), '', null, ...blank, i || kind.order === 'one' ? '' : u(kind.order === 'down' ? '위에서 아래로' : '어느 쪽이 위인지 알 수 없음: 켜는 파일에 적힌 차례')]));
      const total = (key: Key, list: readonly number[]): number | null => (list.length ? size(key, list.reduce((s, v) => s + v, 0)) : null);
      const sums = (items: readonly DeckIn[]): (number | null)[] => [...KEYS.map((key) => total(key, items.flatMap((i) => i.shape[key] ?? []))), ...said.map((key) => total(key, items.flatMap((i) => i.fact.said[key] ?? [])))];
      const own = this.tables.get(kind)!;
      const list = [...found.survey.floors, { key: '', name: u('층 없음') }].flatMap(({ key, name }) => ((items) => (items.length ? [{ name, items, sums: sums(items) }] : []))(kind.items.filter((i) => (i.floor?.key ?? '') === key)));
      for (const f of list) out.push([u('층'), ...lead, null, '', null, f.name, f.items.length, ...f.sums, '']);
      const odds = this.odds(kind);
      // 합은 적은 값을 더한 것이다
      const all = sums(kind.items).map((v, i) => (v === null ? null : Number(list.reduce((s, f) => s + (f.sums[i] ?? 0), 0).toFixed(9))));
      out.push([u('합계'), ...lead, null, '', null, '', kind.items.length, ...all, [...(odds.length ? [u(`파일에 적힌 것은 다름: ${odds.join(' · ')}`)] : []), ...own.notes].join(' · ')]);
    }
    return out;
  }
}
