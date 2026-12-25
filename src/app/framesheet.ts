/**
 * 기둥 · 보 일람표(86차, 순수 — DOM 없음): 기둥과 보의 종류마다 번호 · 단면의 그림과 치수 · 재질 · 층마다의 개수와 길이와 부피를 한 칸에 적는다.
 * 재는 것은 framegauge.ts, 묶고 번호를 매기는 것은 frametypes.ts, 단면의 꼴은 framesection.ts, 칸은 kindcell.ts, 칸을 늘어놓는 것은 joinerysheet.ts layCells, DXF는 dxf.ts, CSV는 csv.ts.
 *
 * - 그림은 형상을 축에 똑바로 자른 단면이고 모든 칸이 같은 축척이다. 폭과 높이에 치수를 놓고, 형강의 웨브와 날개의 두께는 글로 적는다
 * - 길이는 축을 따라 끝에서 끝까지다. 다른 부재나 벽이나 바닥에 묻힌 데도 든다(framejobs.ts의 결정). 부피는 개구부와 잘라 낸 데를 뺀 것이고, 부재끼리 겹쳐 두 번 더해진 부피는 표의 머리에 따로 적는다
 * - 합은 적은 값을 더한 것이라 표의 수를 더한 것과 같다(피트-인치로 적는 길이는 잰 값을 더해 적는다). 축을 정할 수 없는 부재는 길이에서, 형상이 없는 부재는 부피에서도 빠지고 몇 개인지 적는다
 * - 파일에 적힌 수량(Qto_ColumnBaseQuantities · Qto_BeamBaseQuantities)이 잰 것과 다르면 말한다. 다르다고 보는 차이는 벽 종류표(83차)와 같이 길이 1 mm · 부피 0.0005 m³와 값의 0.2% 가운데 큰 것이고, 단면의 넓이는 0.00005 m²다.
 *   길이는 끝에서 끝까지나 부피 ÷ 단면(비스듬히 자른 두 끝의 가운데 사이) 가운데 하나와 맞으면 같은 것으로 본다
 */
import type { FrameSaid } from '../contracts';
import { chainsOf, DIM } from './chains';
import { coordDecimals } from './dxf';
import { isFoot, isRough, lengthNumber, sayer } from './footinch';
import { fmtCount, fmtNum } from './format';
import type { FramesFound } from './framejobs';
import { pill } from './framemarks';
import { sectionText, spansAt } from './framesection';
import type { FrameIn, FrameKind } from './frametypes';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell } from './kindcell';
import type { Paced, PlanCut, PlanLine } from './plancut';
import { widthOf, type Lettering } from './roomtext';
import { uiText } from './screen';

type Sign = NonNullable<PlanCut['signs']>[number];
type Key = 'long' | 'volume';
const KEYS = ['long', 'volume'] as const;
/** 다르다고 보는 가장 작은 차이(m · m² · m³)와 그 몫 */
const LEAST: Readonly<Record<keyof FrameSaid, number>> = { long: 1e-3, area: 5e-5, gross: 5e-4, volume: 5e-4 };
const SHARE = 2e-3;
const NAMES: Readonly<Record<keyof FrameSaid, string>> = { long: 'Length', area: 'CrossSectionArea', gross: 'GrossVolume', volume: 'NetVolume' };

/** 표에서 센 것 */
export interface FrameCounts {
  columns: number;
  beams: number;
  /** 기둥과 보의 종류의 수 */
  kinds: [columns: number, beams: number];
  /** 파일에 적힌 수량이 다른 부재 */
  differs: number;
  /** 형상이 없거나 닫히지 않은 것, 축을 정할 수 없어 부피만 잰 것, 굽거나 꺾인 것, 단면이 길이를 따라 달라지는 것 */
  bare: number;
  blind: number;
  bent: number;
  varies: number;
  rough: number;
}
interface Line {
  name: string;
  count: string;
  cells: Partial<Record<Key, string>>;
}

/** 고리들의 속을 45°로 채우는 줄들(gap 사이로). least보다 짧은 토막은 긋지 않는다(얇은 웨브) */
function shade(loops: readonly (readonly number[])[], gap: number, least: number): number[][] {
  // 45° 돌린 좌표에서 가로로 자른 토막들
  const S = Math.SQRT1_2;
  const turned = loops.map((l) => l.map((v, i) => (i % 2 ? (v - l[i - 1]!) * S : (v + l[i + 1]!) * S)));
  const [lo, hi] = turned.flat().reduce(([a, b], v, i) => (i % 2 ? [Math.min(a, v), Math.max(b, v)] : [a, b]), [Infinity, -Infinity]) as [number, number];
  const out: number[][] = [];
  for (let k = Math.ceil(lo / gap - 0.5) + 0.5; k * gap < hi; k++) for (const [a, b] of spansAt(turned, k * gap, true)) if (b - a > least) out.push([(a - k * gap) * S, (a + k * gap) * S, (b - k * gap) * S, (b + k * gap) * S]);
  return out;
}

/** DXF에 적는 글자: 1:20에서 2 mm */
export const FRAME_PEN: Lettering = { size: 0.2, wide: widthOf };

/** 기둥 · 보 일람표 한 벌. files는 함께 센 겹친 파일들의 이름 */
export class FrameBoard {
  readonly counts: FrameCounts;
  private readonly k: number;
  private readonly say: (m: number) => string;
  private readonly tables = new Map<FrameKind, { floors: Line[]; total: Line; file?: Line; notes: string[] }>();
  constructor(
    private readonly found: FramesFound,
    private readonly unit: { name: string; toMetre: number },
    private readonly files: readonly string[] = [],
  ) {
    const k = (this.k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1);
    const say = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (m) => say([m / k])[0]!;
    const c: FrameCounts = (this.counts = { columns: 0, beams: 0, kinds: [0, 0], differs: 0, bare: 0, blind: 0, bent: 0, varies: 0, rough: 0 });
    for (const kind of found.survey.kinds) {
      this.tables.set(kind, this.table(kind));
      c[kind.beam ? 'beams' : 'columns'] += kind.items.length;
      c.kinds[Number(kind.beam)]!++;
      const { floors, total } = this.tables.get(kind)!;
      c.rough += [...(kind.name?.sizes ?? []).map((v) => this.say(v)), ...[...floors, ...(floors.length > 1 ? [total] : [])].map((l) => l.cells.long ?? '')].filter(isRough).length;
    }
  }
  private amount(key: Key, v: number): string {
    return key === 'long' ? this.say(v) : fmtNum(Number((v / this.found.volume.toSI).toPrecision(5)));
  }
  private valueOf({ shape }: FrameIn, key: Key): number | undefined {
    return shape.why ? undefined : shape[key];
  }
  /** 적힌 수량이 잰 것과 다른 것들의 이름 */
  private wrong({ shape, fact }: FrameIn): (keyof FrameSaid)[] {
    if (shape.why) return [];
    const { long, section, varies, gross, volume } = shape;
    const is: Record<keyof FrameSaid, (number | undefined)[]> = { long: [long, ...(section && !varies ? [gross / section.area] : [])], area: varies ? [] : [section?.area], gross: [gross], volume: [volume] };
    return (Object.keys(is) as (keyof FrameSaid)[]).filter((key) => {
      const said = fact.said[key];
      const list = is[key].flatMap((v) => v ?? []);
      return said !== undefined && list.length > 0 && !list.some((v) => Math.abs(said - v) <= Math.max(LEAST[key], SHARE * v));
    });
  }
  /** 종류의 층마다의 줄과 합 */
  private table(kind: FrameKind): { floors: Line[]; total: Line; file?: Line; notes: string[] } {
    const { counts: c } = this;
    const n = fmtCount;
    const line = (name: string, items: readonly FrameIn[]): Line => ({
      name,
      count: n(items.length),
      cells: Object.fromEntries(KEYS.flatMap((key) => ((l) => (l.length ? [[key, this.amount(key, l.reduce((s, v) => s + v, 0))]] : []))(items.flatMap((i) => this.valueOf(i, key) ?? [])))),
    });
    const by = this.found.survey.floors.flatMap(({ key, name }) => ((l) => (l.length ? [line(name, l)] : []))(kind.items.filter((i) => i.floor?.key === key)));
    const none = kind.items.filter((i) => !i.floor);
    if (none.length) by.push(line(uiText('층 없음'), none));
    const total = line(uiText('합계'), kind.items);
    for (const key of KEYS) if (total.cells[key] !== undefined && !(key === 'long' && isFoot(this.k))) total.cells[key] = String(Number(by.reduce((s, l) => s + Number(l.cells[key] ?? 0), 0).toFixed(9)));
    const count = (want: (i: FrameIn) => unknown): number => kind.items.filter(want).length;
    const [bare, blind, bent, cut] = [count((i) => i.shape.why), count((i) => !i.shape.why && !i.shape.section), count((i) => i.shape.bent), count((i) => i.shape.cut)];
    const wrong = kind.items.map((i) => this.wrong(i));
    const differs = wrong.filter((l) => l.length).length;
    (c.bare += bare), (c.blind += blind), (c.bent += bent), (c.differs += differs);
    if (kind.varies) c.varies += kind.items.length;
    const odd = (Object.keys(NAMES) as (keyof FrameSaid)[]).filter((key) => wrong.some((l) => l.includes(key)));
    // 모든 부재에 적혀 있을 때만 더해 견준다
    const file = KEYS.filter((key) => odd.includes(key) && kind.items.every((i) => i.fact.said[key] !== undefined));
    return {
      floors: by,
      total,
      ...(file.length ? { file: { name: uiText('파일'), count: '', cells: Object.fromEntries(file.map((key) => [key, this.amount(key, kind.items.reduce((s, i) => s + i.fact.said[key]!, 0))])) } } : {}),
      notes: [
        ...(differs ? [uiText(`파일에 적힌 수량이 다른 것 ${n(differs)}개: ${odd.map((key) => NAMES[key]).join(' · ')}`)] : []),
        ...(cut ? [uiText(`끝을 비스듬히 자르거나 파내거나 덧붙인 것 ${n(cut)}개`)] : []),
        ...(bent ? [uiText(`굽거나 꺾인 것 ${n(bent)}개: 단면의 가운데를 따라 잼`)] : []),
        ...(bare ? [uiText(`형상이 없거나 닫혀 있지 않아 더하지 않은 것 ${n(bare)}개`)] : []),
        ...(blind ? [uiText(`축과 단면을 알 수 없어 부피만 더한 것 ${n(blind)}개`)] : []),
      ],
    };
  }
  private size({ name }: FrameKind): string {
    return name ? uiText(`단면 ${sectionText(name, this.say)}`) : uiText('단면을 알 수 없음');
  }
  /** 칸에 적을 글들(그림과 표 사이) */
  private rows(kind: FrameKind): string[] {
    return [
      kind.type || uiText('타입의 이름 없음'),
      this.size(kind),
      ...(kind.varies ? [uiText(`길이를 따라 단면이 달라짐: 가장 작은 데 ${kind.varies.map((v) => this.say(v)).join('×')}`)] : []),
      ...(kind.profiles.length ? [uiText(`파일의 단면 이름: ${kind.profiles.join(' · ')}`)] : []),
      kind.materials.length ? kind.materials.join(' + ') : uiText('재질이 적혀 있지 않음'),
      ...this.tables.get(kind)!.notes,
    ];
  }
  /** 표의 머리에 적을 글들 */
  private notes(): string[] {
    const { counts: c, found } = this;
    const n = fmtCount;
    const { tagged } = found.survey;
    const own = tagged.filter((v) => v !== null);
    const lap = Number((found.lap / found.volume.toSI).toPrecision(2));
    return [
      uiText(`기둥 ${n(c.kinds[0])}종류 ${n(c.columns)}개, 보 ${n(c.kinds[1])}종류 ${n(c.beams)}개`),
      uiText(
        own.every(Boolean)
          ? '번호: 파일에 적힌 Reference(Pset_ColumnCommon · Pset_BeamCommon)입니다.'
          : own.some(Boolean)
            ? tagged[0]
              ? '번호: 기둥은 파일에 적힌 Reference이고, 보는 이 앱이 단면이 큰 것부터 매겼습니다.'
              : '번호: 보는 파일에 적힌 Reference이고, 기둥은 이 앱이 단면이 큰 것부터 매겼습니다.'
            : '번호: 이 앱이 단면이 큰 것부터 매겼습니다. 파일의 Reference는 없거나, 종류마다 하나가 아니거나, 도면에 적기에 깁니다.',
      ),
      uiText('단면: 부재를 축에 똑바로 자른 것입니다. 네모는 폭×높이, 형강은 높이×폭×웨브×날개의 차례입니다. 보의 그림은 위가 위쪽입니다.'),
      uiText('길이: 부재의 축을 따라 끝에서 끝까지 잰 것입니다. 다른 부재나 벽이나 바닥에 묻힌 데도 들고, 끝을 비스듬히 잘랐으면 긴 쪽까지입니다.'),
      uiText('부피: 개구부와 잘라 낸 데를 뺀 것입니다.'),
      ...(lap > 0 ? [uiText(`기둥과 보가 서로 겹친 데는 빼지 않았습니다. 두 번 더해진 부피는 모두 약 ${fmtNum(lap)} ${found.volume.symbol}입니다.`)] : []),
      ...(this.files.length ? [`${uiText('함께 센 겹친 파일:')} ${this.files.join(' · ')}`] : []),
    ];
  }
  private title(key: 'floor' | 'count' | Key): string {
    return { floor: uiText('층'), count: uiText('개수'), long: `${uiText('길이')} (${isFoot(this.k) ? 'ft-in' : this.unit.name})`, volume: `${uiText('부피')} (${this.found.volume.symbol})` }[key];
  }

  /** DXF 한 장의 너비(m) */
  width(pen: Lettering): number {
    return widthFor(this.cells(pen), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    const [first] = this.found.survey.kinds;
    return layCells(this.cells(pen), { id: first!.items[0]!.id, layer: first!.beam ? 'IfcBeam' : 'IfcColumn', notes: this.notes() }, this.k, pen, room);
  }

  private cells(pen: Lettering): Cell[] {
    const t = DIM * pen.size;
    return this.found.survey.kinds.map((kind): Cell => {
      const [{ id }, layer] = [kind.items[0]!, kind.beam ? 'IfcBeam' : 'IfcColumn'];
      const table = this.tables.get(kind)!;
      const keys = (['floor', 'count', ...KEYS] as const).filter((key) => key === 'floor' || key === 'count' || table.total.cells[key] !== undefined);
      const lines = [...table.floors, ...(table.floors.length > 1 ? [table.total] : []), ...(table.file ? [table.file] : [])];
      const word = (l: Line, key: (typeof keys)[number]): string => (key === 'floor' ? l.name : key === 'count' ? l.count : (l.cells[key] ?? ''));
      const { section, name } = kind;
      const art = section && ((): Parameters<typeof kindCell>[0]['art'] => {
        const { w, h } = section;
        const chain = (n: [number, number], long: number, text: string) => chainsOf({ n, u: n[0] ? [0, 1] : [1, 0] }, [{ t: 0, w: 0 }, { t: long, w: 0 }], () => [text], pen);
        // 둥근 단면은 지름 하나로 말한다
        const round = name?.form === 'round' || name?.form === 'pipe';
        const [below, beside] = [chain([0, -1], w, round ? `Ø${this.say(name.sizes[0]!)}` : this.say(w)), round ? null : chain([-1, 0], h, this.say(h))];
        const [left, right] = [Math.min(0, below.lo, beside ? -beside.depth : 0), Math.max(w, below.hi)];
        const [under, over] = [Math.min(-below.depth, beside?.lo ?? 0), Math.max(h, beside?.hi ?? 0)];
        return {
          wide: right - left,
          high: h,
          below: -under,
          over: over - h,
          draw: (sheet, x, y, room) => {
            const dx = x + (room - right + left) / 2 - left;
            const move = (points: readonly number[], closed: boolean): PlanLine => ({ points: points.map((v, i) => v + (i % 2 ? y : dx)), closed });
            sheet.elements.push({ id, layer, lines: section.loops.map((l) => move(l, true)) });
            sheet.signs!.push({ id, layer, lines: shade(section.loops, 0.9 * t, 0.4 * t).map((l) => move(l, false)), texts: [] });
            const dims: Sign = { id, layer, lines: [], texts: [] };
            for (const c of [below, beside]) c?.draw(0, false, (...p) => void dims.lines.push(move(p.flat(), false)), (l) => void dims.texts.push({ ...l, x: l.x + dx, y: l.y + y }));
            sheet.tags!.push(dims);
          },
        };
      })();
      return kindCell(
        {
          id,
          layer,
          mark: kind.mark,
          plate: pill,
          count: uiText(`모두 ${fmtCount(kind.items.length)}개`),
          rows: this.rows(kind),
          whole: this.size(kind),
          heads: keys.map((key) => this.title(key)),
          lines: lines.map((l) => ({ words: keys.map((key) => word(l, key)), ...(l === table.total ? { line: true } : {}) })),
          art: art ?? null,
        },
        pen,
      );
    });
  }

  /** CSV의 줄들: 머리, 종류마다 층마다의 줄과 합. 수는 단위를 뺀 수로 적는다 */
  csv(): (string | number | null)[][] {
    const { found, k } = this;
    const { area, volume } = found;
    const long = isFoot(k) ? 'ft' : this.unit.name;
    const u = uiText;
    const len = (v: number | undefined): number | null => (v === undefined ? null : lengthNumber(v / k, k, Math.max(0, coordDecimals(k) - 1)));
    const size = (key: keyof FrameSaid, v: number): number | null => (key === 'long' ? len(v) : Number((v / (key === 'area' ? area : volume).toSI).toPrecision(5)));
    const said = (['long', 'gross', 'volume'] as const).filter((key) => found.survey.kinds.some((x) => x.items.some((i) => i.fact.said[key] !== undefined)));
    const symbol = { long, gross: volume.symbol, volume: volume.symbol } as const;
    const out: (string | number | null)[][] = [[u('구분'), u('부재'), u('번호'), u('타입의 이름'), u('단면'), `${u('폭')} (${long})`, `${u('높이')} (${long})`, `${u('단면 넓이')} (${area.symbol})`, u('파일의 단면 이름'), u('재질'), u('층'), u('개수'), `${u('길이')} (${long})`, `${u('부피')} (${volume.symbol})`, ...said.map((key) => `${u('파일')} ${NAMES[key]} (${symbol[key]})`), u('비고')]];
    for (const kind of found.survey.kinds) {
      const { section } = kind;
      const lead = [u(kind.beam ? '보' : '기둥'), kind.mark, kind.type, kind.name ? sectionText(kind.name, (m) => String(len(m))) : '', len(section?.w), len(section?.h), section ? size('area', section.area) : null, kind.profiles.join(' · '), kind.materials.join(' + ')] as const;
      const total = (items: readonly FrameIn[], key: keyof FrameSaid, of: (i: FrameIn) => number | undefined): number | null => ((l) => (l.length ? size(key, l.reduce((s, v) => s + v, 0)) : null))(items.flatMap((i) => of(i) ?? []));
      const sums = (items: readonly FrameIn[]): (number | null)[] => [...KEYS.map((key) => total(items, key, (i) => this.valueOf(i, key))), ...said.map((key) => total(items, key, (i) => i.fact.said[key]))];
      for (const { key, name } of [...found.survey.floors, { key: '', name: u('층 없음') }]) {
        const items = kind.items.filter((i) => (i.floor?.key ?? '') === key);
        if (items.length) out.push([u('층'), ...lead, name, items.length, ...sums(items), '']);
      }
      const own = this.tables.get(kind)!;
      const varies = kind.varies ? [u(`길이를 따라 단면이 달라짐: 가장 작은 데 ${kind.varies.map((v) => len(v)).join('×')}`)] : [];
      out.push([u('합계'), ...lead, '', kind.items.length, ...sums(kind.items).map((v, i) => (i < KEYS.length && v !== null && !(i === 0 && isFoot(k)) ? Number(own.total.cells[KEYS[i]!]!) : v)), [...varies, ...own.notes].join(' · ')]);
    }
    return out;
  }
}
