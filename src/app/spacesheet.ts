/**
 * 설비와 기구 앞에 비워 둘 자리의 표와 그림(121차, 순수 — DOM 없음): 기구마다의 결과, 들어온 것, 규칙마다 걸린 수, 층마다의 평면, 모형에 얹을 상자. 모으는 것은 spacejobs.ts, 셈은 spacegauge.ts, 규칙은 spacebook.ts.
 *
 * - 번호는 기구의 것이다(E1 — 낮은 층부터, 층 안에서는 위에서 아래로). 기구 하나에 규칙과 쪽마다 한 줄이다
 * - 앞을 모르는 기구, 형상이 없는 벽이 있는 층의 기구, 걸린 기구가 없는 규칙은 저마다 적는다: 보지 않은 것을 비어 있다고 하지 않는다. 배치 축과 벽이 다른 쪽을 말한 기구는 결과의 곁에 확인하라고 적는다
 * - 평면: 벽, 기구의 둘레, 비워 둘 자리, 번호. 걸린 자리는 굵게 긋고 대각선을 넣는다. 앞을 모르는 기구에는 물음표를 붙인다
 * - 파일에 적힌 빈 자리(122차)는 넣은 규칙의 줄과 따로 적는다: 비워 둘 쪽이 「파일에 적힌 자리」이고 깊이가 없다. 들어온 깊이만 간섭 찾기의 셈으로 적는다. 평면에는 그 입체를 위에서 본 둘레를 긋는다
 * - 길이는 파일의 길이 단위로 적는다. 넣은 규칙과 견줄 뿐이고 어느 규정에 맞는지는 말하지 않는다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import type { Mesh3d } from 'opencad-viewer3d';
import { shadowOf } from './areajobs';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { coordDecimals } from './dxf';
import { isFoot, sayer, type Say } from './footinch';
import { fmtCount } from './format';
import type { JoineryFloor } from './joinery';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { loopsIn, shadowIn } from './planarea';
import { fileOf, type Paced, type PlanCut, type PlanLine } from './plancut';
import { clipped, PlanTags } from './plantags';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { type Box, boxOf } from './shelf';
import { cellsOf, type SpaceSide } from './spacebook';
import { cornersOf, type FrontBy, type P2, type P3, type SpaceZone } from './spacegauge';
import type { SpaceHit, SpaceItem, SpaceRow, SpacesFound, SpaceState } from './spacejobs';
import { tableCells, type Table } from './thermsheet';

const LAYER = 'IfcDistributionElement';
export const STATE_WORDS: Readonly<Record<SpaceState, string>> = { blocked: '막힘', pit: '설 바닥이 없음', swing: '문이 열리며 씀', front: '앞을 모름', blind: '모름(형상이 없는 벽이 있음)', free: '비어 있음' };
export const BY_WORDS: Readonly<Record<FrontBy, string>> = { picked: '직접 고름', both: '배치 축과 벽', axis: '배치 축', wall: '벽의 반대쪽' };
export const HIT_WORDS: Readonly<Record<SpaceHit['kind'], string>> = { body: '들어와 있음', swing: '문이 열리며 들어옴', maybe: '문의 여는 쪽을 모름', zone: '다른 기구의 빈 자리와 겹침' };
const ORDER: readonly SpaceState[] = ['blocked', 'pit', 'swing', 'front', 'blind', 'free'];
/** 줄마다의 쪽: 양옆은 기구를 마주 보고 선 사람의 왼쪽과 오른쪽이다 */
type Way = SpaceSide | 'left' | 'right' | 'file';
const WAY_WORDS: Readonly<Record<Way, string>> = { file: '파일에 적힌 자리', front: '앞', sides: '양옆', back: '뒤', top: '위', bottom: '아래', left: '왼쪽', right: '오른쪽' };

/** 앞을 몰라도 되는 쪽 */
export const FRONTLESS: readonly Way[] = ['top', 'bottom', 'file'];
export interface SpaceLine extends SpaceRow {
  no: string;
  of: SpaceItem;
  way: Way;
  bad: boolean;
}

export class SpaceBoard {
  readonly lines: SpaceLine[];
  readonly counts: { items: number; rows: number; kinds: Partial<Record<SpaceState, number>>; odd: number; unknown: number; free: number };
  readonly say: Say;
  private readonly unit: { name: string; toMetre: number };
  /** 장면 좌표에 더하면 파일의 좌표(m)가 되는 것 */
  shift: readonly [number, number, number] = [0, 0, 0];
  private readonly nos: string[];
  constructor(readonly found: SpacesFound, unit: ModelIndexData['lengthUnit']) {
    const k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1;
    this.unit = { name: unit.name, toMetre: k };
    const words = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (row, total) => words(row.map((v) => v / k), total === undefined ? total : total / k);
    const { items, rows, set } = found;
    const mid = items.map((i): P2 => ((c) => [(c[0]! + c[3]!) / 2, (c[1]! + c[4]!) / 2])(boundsIn(i)));
    const order = items.map((_, i) => i).sort((a, b) => (items[a]!.floor?.z ?? Infinity) - (items[b]!.floor?.z ?? Infinity) || Math.floor(mid[b]![1] * 2) - Math.floor(mid[a]![1] * 2) || mid[a]![0] - mid[b]![0] || items[a]!.id - items[b]!.id);
    this.nos = items.map((_, i) => `E${order.indexOf(i) + 1}`);
    const seat = new Map(order.map((x, i) => [x, i]));
    this.lines = rows.map((r): SpaceLine => {
      const of = items[r.item]!;
      const side = r.clear ? 'file' : set.rules![r.rule]!.side;
      const way: Way = side !== 'sides' || r.face < 0 ? side : r.face === (of.front.side + 1) % 4 === (turnOf(of) > 0) ? 'right' : 'left';
      return { ...r, no: this.nos[r.item]!, of, way, bad: r.state === 'blocked' || r.state === 'pit' || r.state === 'swing' || r.hits.length > 0 };
    }).sort((a, b) => seat.get(a.item)! - seat.get(b.item)! || Number(!!a.clear) - Number(!!b.clear) || a.rule - b.rule || a.face - b.face);
    const kinds: Partial<Record<SpaceState, number>> = {};
    for (const l of this.lines) kinds[l.state] = (kinds[l.state] ?? 0) + 1;
    this.counts = { items: items.length, rows: rows.length, kinds, odd: items.filter((i) => i.front.odd).length, unknown: items.filter((i) => i.front.side < 0 && i.rules.length).length, free: kinds.free ?? 0 };
  }
  one(v: number): string {
    return this.say([v])[0]!;
  }
  long(v: number): string {
    return isFoot(this.unit.toMetre) ? this.one(v) : `${this.one(v)} ${this.unit.name}`;
  }
  private get measure(): string {
    return isFoot(this.unit.toMetre) ? 'ft-in' : this.unit.name;
  }
  state({ state }: Pick<SpaceRow, 'state'>): string {
    return uiText(STATE_WORDS[state]);
  }
  way({ way }: Pick<SpaceLine, 'way'>): string {
    return uiText(WAY_WORDS[way]);
  }
  by({ of, way }: Pick<SpaceLine, 'of' | 'way'>): string {
    return FRONTLESS.includes(way) ? '-' : of.front.by ? uiText(BY_WORDS[of.front.by]) : uiText('앞을 모름');
  }
  /** 결과의 곁에 적을 것들 */
  private more(l: SpaceLine): string {
    const u = uiText;
    return [
      ...(l.of.front.odd && !FRONTLESS.includes(l.way) ? [u('배치 축과 벽이 다른 쪽을 말함: 앞을 확인')] : []),
      ...(l.unfloored ? [u('바닥을 찾지 못해 층의 높이에서 잼')] : []),
      ...(l.tied ? [u(`기구에 이어진 관 ${fmtCount(l.tied)}개가 지남`)] : []),
      ...(l.skipped.length ? [`${u('보지 않은 것:')} ${l.skipped.join(', ')}`] : []),
    ].join(' · ');
  }
  whom(h: Pick<SpaceHit, 'name' | 'cls' | 'id' | 'kind'>): string {
    const own = h.kind === 'zone' ? this.nos[this.found.items.findIndex((i) => i.id === h.id)] : undefined;
    return [own, h.name || h.cls].filter(Boolean).join(' ');
  }
  /** 「비워 둘 깊이 1,000 mm · 남은 깊이 680 mm · 책상」 */
  told(l: SpaceLine): string {
    const u = uiText;
    const names = l.hits.map((h) => (h.kind === 'body' ? this.whom(h) : `${this.whom(h)}(${u(HIT_WORDS[h.kind])})`));
    if (l.clear) return [...(names.length ? [`${u('들어온 깊이')} ${this.long(l.hits[0]!.into)}`, names.join(', ')] : [u('파일에 적힌 자리')]), this.more(l)].filter(Boolean).join(' · ');
    const rule = this.found.set.rules![l.rule]!;
    return [`${u('비워 둘 깊이')} ${this.long(rule.deep)}`, ...(l.zone ? [`${u('남은 깊이')} ${this.long(l.left)}`] : []), ...(names.length ? [names.join(', ')] : []), this.more(l)].filter(Boolean).join(' · ');
  }

  notes(): string[] {
    const u = uiText;
    const { found, counts: c } = this;
    const { set } = found;
    const none = (set.rules ?? []).filter((_, i) => !found.counts[i]);
    const file = [
      ...(found.told ? [u(`파일에 적힌 빈 자리 ${fmtCount(found.told)}곳을 보았습니다. 다른 것의 몸과 겹쳤는지와 그 깊이는 간섭 찾기의 셈이고, 빈 자리끼리 겹친 것은 말하지 않습니다.`)] : [u('파일에 적힌 빈 자리는 없습니다.')]),
      ...(found.lame.length ? [`${u('적힌 빈 자리의 형상을 만들지 못한 것:')} ${found.lame.join(', ')}`] : []),
      ...(found.typed ? [u(`형식에만 빈 자리가 적힌 요소 ${fmtCount(found.typed)}개는 그 자리를 보지 않았습니다.`)] : []),
    ];
    if (!set.rules?.length) return [...file, u('넣은 규칙은 없습니다.'), ...this.rest()];
    return [
      ...file,
      u('넣은 규칙의 자리만 보았습니다. 깊이는 기구의 가장 튀어나온 데(손잡이까지)에서, 높이는 기구 앞의 바닥에서 쟀습니다. 어느 규정에 맞는지는 말하지 않습니다.'),
      `${u('앞을 안 법:')} ${set.axis ? u(`배치 축의 ${set.axis}를 앞으로 보았습니다.`) : u('같은 형식의 다른 것이 벽에 붙은 꼴에서 배치 축의 앞을 배웠습니다.')} ${u('벽에 한쪽만 붙은 것은 그 반대쪽을 앞으로 보았습니다.')}`,
      ...(c.unknown ? [u(`앞을 모르는 기구 ${fmtCount(c.unknown)}개는 앞과 뒤와 옆을 보지 않았습니다.`)] : []),
      ...(none.length ? [`${u('걸린 기구가 없는 규칙:')} ${none.map((r) => r.what || u('고른 것')).join(' / ')}`] : []),
      ...(found.runs ? [u(`이름은 맞지만 관이나 벽이나 바닥이나 보라서 넣지 않은 것 ${fmtCount(found.runs)}개`)] : []),
      ...(found.twins ? [u(`같은 자리에 두 번 적혀 한 번만 본 것 ${fmtCount(found.twins)}개`)] : []),
      ...(found.bare.length ? [`${u('형상이 없어 보지 못한 것:')} ${found.bare.map((b) => b.name).join(', ')}`] : []),
      ...this.rest(),
    ];
  }
  /** 규칙이 있든 없든 할 말들 */
  private rest(): string[] {
    const u = uiText;
    const { set, site } = this.found;
    return [
      ...(set.skip ? [`${u('막는 것으로 보지 않은 말:')} ${set.skip}`] : []),
      ...(set.shut ? [u('닫힌 문짝은 막는 것으로 보지 않았습니다.')] : []),
      ...site.around.blind.map((b) => u(`${b.floor?.name ?? '-'}: 형상이 없는 벽이나 기둥 ${fmtCount(b.count)}개가 어디를 막는지 모릅니다.`)),
      ...(site.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.mute.join(' · ')}`] : []),
    ];
  }

  /** 두 판을 견줄 때: 규칙마다 · 결과마다의 수와, 막힌 기구의 이름 */
  totals(): { key: string; name: string; text: string }[] {
    const rules = [...(this.found.set.rules ?? []).map((r) => [r.what || uiText('고른 것'), uiText(WAY_WORDS[r.side])]), [uiText(WAY_WORDS.file)]];
    return rules.flatMap((name, i) => ORDER.flatMap((s) => {
      const own = this.lines.filter((l) => (l.clear ? rules.length - 1 : l.rule) === i && l.state === s);
      return own.length ? [{ key: `${i === rules.length - 1 ? 'file' : i} ${s}`, name: [...name, uiText(STATE_WORDS[s])].join(' · '), text: `${uiText(`${fmtCount(own.length)}곳`)}${s === 'free' ? '' : `: ${[...new Set(own.map((l) => l.of.name))].sort().join(', ')}`}` }] : [];
    }));
  }

  private rule({ rule, clear }: Pick<SpaceRow, 'rule' | 'clear'>): string[] {
    return clear ? [uiText(WAY_WORDS.file)] : cellsOf(this.found.set.rules![rule]!, this.unit.toMetre, uiText);
  }
  tables(): Table[] {
    const u = uiText;
    const m = ` (${this.measure})`;
    const { found } = this;
    const ranked = [...this.lines].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || Number(b.bad) - Number(a.bad));
    const hits = ranked.flatMap((l) => l.hits.map((h) => ({ l, h })));
    return [
      {
        mark: u('비워 둘 자리'), count: u(`모두 ${fmtCount(ranked.length)}개`),
        heads: [u('번호'), u('층'), u('이름'), u('비워 둘 쪽'), u('앞을 안 법'), u('비워 둘 깊이') + m, u('남은 깊이') + m, u('결과'), u('비고')],
        rows: ranked.map((l) => [l.no, l.of.floor?.name ?? '', l.of.name, this.way(l), this.by(l), l.clear ? '-' : this.one(found.set.rules![l.rule]!.deep), l.zone ? this.one(l.left) : '-', this.state(l), this.more(l)]),
      },
      ...(hits.length ? [{
        mark: u('들어온 것'), count: u(`모두 ${fmtCount(hits.length)}개`),
        heads: [u('번호'), u('비워 둘 쪽'), u('들어온 것'), u('클래스'), u('어떻게'), u('남은 깊이') + m, u('들어온 깊이') + m],
        rows: hits.map(({ l, h }) => [l.no, this.way(l), this.whom(h), h.cls, u(HIT_WORDS[h.kind]), l.clear ? '-' : this.one(h.left), this.one(h.into)]),
      }] : []),
      ...(found.set.rules?.length ? [{
        mark: u('넣은 규칙'), count: '',
        heads: [u('무엇에'), u('비워 둘 쪽'), u('깊이') + m, u('폭') + m, u('높이') + m, u('걸린 기구')],
        rows: (found.set.rules ?? []).map((r, i) => [r.what || u('고른 것'), u(WAY_WORDS[r.side]), this.one(r.deep), r.wide === undefined ? u('기구의 폭') : this.one(r.wide), r.high ? `${this.one(r.high[0])} ~ ${this.one(r.high[1])}` : r.side === 'top' || r.side === 'bottom' ? '-' : u('기구의 위까지'), found.counts[i] ? fmtCount(found.counts[i]!) : u('없음')]),
      }] : []),
    ];
  }

  private get id(): ExpressId {
    return this.found.items[0]?.id ?? 0;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id } = this;
    const [first, ...rest] = this.tables().map((x) => tableCells([x], { id, layer: LAYER }, pen, room));
    const { items } = this.found;
    const floors = [...new Map(items.map((i) => [i.floor?.key ?? '', i.floor])).values()].sort((a, b) => (a?.z ?? Infinity) - (b?.z ?? Infinity));
    const plans = floors.map((f) => {
      const own = items.flatMap((x, i) => ((x.floor?.key ?? '') === (f?.key ?? '') ? [i] : []));
      return kindCell({ id, layer: LAYER, plate: (...at: Parameters<typeof plaque>) => plaque(...at), heads: [], lines: [], rows: [], mark: `${f?.name ?? uiText('층 없음')} ${uiText('비워 둘 자리 평면')}`, count: uiText(`기구 ${fmtCount(own.length)}개`), art: this.plan(f, own, pen) }, pen);
    });
    return [...first!, ...plans, ...rest.flat()];
  }
  /** 한 층의 평면 */
  private plan(floor: JoineryFloor | null, own: readonly number[], pen: Lettering): KindCell['art'] {
    const { id, found } = this;
    const { around } = found.site;
    const t = DIM * pen.size;
    const lines = this.lines.filter((l) => own.includes(l.item));
    const flats = lines.filter((l) => l.zone && !l.zone.d[2]);
    const told = lines.flatMap((l) => (l.clear ? [{ l, loops: loopsIn(shadowIn(l.clear.P, Array.from({ length: l.clear.P.length / 3 }, (_, k) => k * 3))) }] : []));
    const [x0, y0, x1, y1] = boxOf([...own.flatMap((i) => outlineOf(found.items[i]!).flat()), ...flats.flatMap((l) => ringOf(l.zone!).flat()), ...told.flatMap(({ loops }) => loops.flat())]);
    const pad = 4 * t;
    const z = floor?.z ?? own.reduce((m, i) => Math.min(m, found.items[i]!.body.lo), Infinity);
    const walls = around.at([x0 - pad, y0 - pad, z + 0.05, x1 + pad, y1 + pad, z + 2]).filter((w) => w.role === 'wall').map((w) => shadowOf(w.el));
    const legend = [uiText('비워 둘 자리'), uiText('막혔거나 문이 쓰는 자리'), uiText('물음표는 앞을 모르는 기구')];
    return {
      wide: Math.max(x1 - x0 + 2 * pad, (3.4 + legend.reduce((m, s) => Math.max(m, pen.wide(s)), 0)) * t), high: y1 - y0 + 2 * pad, below: 5.4 * t, over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
        const frame: Box = [x0 + dx - pad, y0 + dy - pad, x1 + dx + pad, y1 + dy + pad];
        type Sign = NonNullable<PlanCut['signs']>[number];
        const wall: Sign = { id, layer: 'IfcWall', lines: walls.flatMap((s) => loopsIn(s).flatMap((p) => clipped(p, dx, dy, frame))), texts: [] };
        const thin: Sign = { id, layer: LAYER, lines: [], texts: [] };
        const bold: Sign = { id, layer: LAYER, lines: [], texts: [], bold: true };
        const tags = new PlanTags(thin, frame, pen, t);
        const move = (l: readonly P2[]): P2[] => l.map((p) => [p[0] + dx, p[1] + dy]);
        const loop = (l: readonly P2[]): PlanLine => ({ points: l.flat(), closed: true });
        for (const l of flats) {
          const ring = move(ringOf(l.zone!));
          (l.bad ? bold : thin).lines.push(loop(ring), ...(l.bad ? [{ points: [...ring[0]!, ...ring[2]!], closed: false }] : []));
        }
        for (const { l, loops } of told) (l.bad ? bold : thin).lines.push(...loops.map((p): PlanLine => ({ points: p.map((v, k) => v + (k % 2 ? dy : dx)), closed: true })));
        const rims = new Map(own.map((i) => [i, move(outlineOf(found.items[i]!))]));
        for (const ring of rims.values()) thin.lines.push(loop(ring));
        /** 기구의 속에 번호가 들면 거기 적는다. 들지 않는 작은 기구는 곁의 빈 데다 */
        const sizes = new Map(own.map((i) => {
          const [bx0, by0, bx1, by1] = boxOf(rims.get(i)!.flat());
          const text = `${this.nos[i]!}${found.items[i]!.front.side < 0 ? '?' : ''}`;
          const [w, h] = [(pen.wide(text) * t) / 2, 0.6 * t];
          return [i, { c: [(bx0 + bx1) / 2, (by0 + by1) / 2] as P2, half: [(bx1 - bx0) / 2, (by1 - by0) / 2] as P2, w, h, text, fits: found.items[i]!.body.faces.every((f) => (f.to - f.from) / 2 > Math.hypot(w, h)) }] as const;
        }));
        for (const { c, half, fits } of sizes.values()) if (!fits) tags.block([c[0] - half[0], c[1] - half[1], c[0] + half[0], c[1] + half[1]]);
        // 걸린 기구의 번호부터 자리를 갖는다
        const bad = new Set(lines.filter((l) => l.bad || l.state === 'front').map((l) => l.item));
        for (const i of [...own].sort((a, b) => Number(bad.has(b)) - Number(bad.has(a)))) {
          const { c, half, w, h, text, fits } = sizes.get(i)!;
          const spots = [0.4, 1.4, 2.6, 4, 6].flatMap((d) => [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]].map(([p, q]): P2 => [c[0] + p! * (half[0] + w + d * t), c[1] + q! * (half[1] + h + d * t)]));
          tags.put(text, c, fits ? [c, ...spots] : spots, true);
        }
        const say = (text: string, y: number): void => void thin.texts.push({ text, x: x + 3 * t + (pen.wide(text) * t) / 2, y, height: t, width: pen.wide(text) * t, left: true });
        legend.forEach((text, i) => {
          const y = base - (1.1 + 1.7 * i) * t;
          if (i < 2) (i ? bold : thin).lines.push({ points: [x, y - 0.5 * t, x + 2.2 * t, y - 0.5 * t, x + 2.2 * t, y + 0.5 * t, x, y + 0.5 * t], closed: true });
          say(text, y);
        });
        sheet.signs!.push(wall, thin, bold);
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
  /** CSV: 자리마다 한 줄, 그 아래에 들어온 것마다 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { toMetre: k } = this.unit;
    const unit = ` (${isFoot(k) ? 'ft' : this.unit.name})`;
    const len = (v: number | undefined): number | null => (v === undefined ? null : Number((v / k).toFixed(Math.max(0, coordDecimals(k)))));
    const house = (f: JoineryFloor | null): [string, string] => [f?.house ?? '', !f ? '' : f.house && f.name.startsWith(`${f.house} · `) ? f.name.slice(f.house.length + 3) : f.name];
    const at = (p: Readonly<P3>): (number | null)[] => p.map((v, i) => len(v + this.shift[i]!));
    const middle = (l: SpaceLine): P3 => (l.clear ? ([0, 1, 2].map((i) => (l.clear!.box[i]! + l.clear!.box[i + 3]!) / 2) as P3) : l.zone ? ([0, 1, 2].map((i) => l.zone!.o[i]! + (l.zone!.d[i]! * l.zone!.deep) / 2) as P3) : ((c) => [(c[0]! + c[3]!) / 2, (c[1]! + c[4]!) / 2, (c[2]! + c[5]!) / 2])(boundsIn(l.of)));
    return [
      [u('구분'), u('번호'), u('건물'), u('층'), u('이름'), u('클래스'), u('규칙'), u('비워 둘 쪽'), u('앞을 안 법'), u('비워 둘 깊이') + unit, u('폭') + unit, u('높이') + unit, u('남은 깊이') + unit, u('들어온 깊이') + unit, u('결과'), u('비고'), `X${unit}`, `Y${unit}`, `Z${unit}`],
      ...this.lines.flatMap((l): (string | number | null)[][] => {
        const [what] = this.rule(l);
        const deep = this.found.set.rules?.[l.rule]?.deep;
        const head = [l.no, ...house(l.of.floor)];
        return [
          [u('비워 둘 자리'), ...head, l.of.name, l.of.cls, what!, this.way(l), this.by(l), len(deep), l.zone ? len(2 * l.zone.hu) : null, l.zone ? len(2 * l.zone.hv) : null, l.zone ? len(l.left) : null, null, this.state(l), this.more(l), ...at(middle(l))],
          ...l.hits.map((h): (string | number | null)[] => [u('들어온 것'), ...head, this.whom(h), h.cls, what!, this.way(l), null, null, null, null, l.clear ? null : len(h.left), len(h.into), u(HIT_WORDS[h.kind]), null, ...at(h.at)]),
        ];
      }),
    ];
  }
  /** 모형에서 볼 요소들: 그 기구와 들어온 것들 */
  near(l: SpaceLine): ExpressId[] {
    return [...new Set([l.of.id, ...l.hits.map((h) => h.id)])];
  }
  /** 비워 둘 상자들을 모형에 얹을 면으로: 걸린 것은 빨강, 빈 것은 초록, 비었다고 할 수 없는 것은 노랑 */
  boxes(lines: readonly SpaceLine[]): Mesh3d[] {
    return lines.flatMap((l, i): Mesh3d[] => {
      if (l.clear) return [{ id: `space ${i}`, color: tint(l), origin: originOf(l.clear.P), positions: Float32Array.from(l.clear.P, (v, k) => v - l.clear!.P[k % 3]!), triangleEdges: false }];
      if (!l.zone) return [];
      const c = cornersOf(l.zone);
      const origin = c[0]!;
      const tri = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 7, 2, 7, 3, 3, 7, 4, 3, 4, 0];
      return [{ id: `space ${i}`, color: tint(l), origin, positions: Float32Array.from(tri.flatMap((n) => c[n]!.map((v, k) => v - origin[k]!))), triangleEdges: false }];
    });
  }
  /** 상자의 모서리들(처음 점 기준) */
  edges(lines: readonly SpaceLine[]): { origin: P3; positions: Float32Array } | null {
    const pairs = [0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7];
    const all = lines.flatMap((l): readonly (readonly number[])[] => (l.clear ? creases(l.clear.P) : l.zone ? ((c) => pairs.map((n) => c[n]!))(cornersOf(l.zone)) : []));
    const [origin] = all;
    return origin ? { origin: [origin[0]!, origin[1]!, origin[2]!], positions: Float32Array.from(all.flatMap((p) => p.map((v, k) => v - origin[k]!))) } : null;
  }
  /** 이슈에 붙일 부재: 처음 연 파일의 것 */
  owner = (l: SpaceLine): ExpressId => this.near(l).find((id) => !fileOf(id)) ?? 0;
}
const originOf = (P: Float64Array): P3 => [P[0]!, P[1]!, P[2]!];
const tint = (l: SpaceLine): Mesh3d['color'] => (l.bad ? [0.86, 0.15, 0.12, 0.38] : l.state === 'free' ? [0.12, 0.62, 0.3, 0.22] : [0.92, 0.7, 0.1, 0.3]);
/** 입체의 꺾인 모서리들(두 점씩): 맞댄 두 세모의 면이 20° 넘게 다르거나 한 세모만 쓰는 변 */
function creases(P: Float64Array): P3[] {
  const edges = new Map<string, { a: P3; b: P3; n: P3[] }>();
  const key = (p: P3): string => p.map((v) => Math.round(v * 1e4)).join();
  for (let o = 0; o + 8 < P.length; o += 9) {
    const t = [0, 3, 6].map((k): P3 => [P[o + k]!, P[o + k + 1]!, P[o + k + 2]!]) as [P3, P3, P3];
    const [u, v] = [t[1].map((x, k) => x - t[0][k]!), t[2].map((x, k) => x - t[0][k]!)];
    const n: P3 = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const l = Math.hypot(...n);
    if (!(l > 1e-12)) continue;
    t.forEach((a, i) => {
      const b = t[(i + 1) % 3]!;
      const k = [key(a), key(b)].sort().join(' ');
      (edges.get(k) ?? edges.set(k, { a, b, n: [] }).get(k)!).n.push([n[0] / l, n[1] / l, n[2] / l]);
    });
  }
  return [...edges.values()].flatMap(({ a, b, n }) => (n.length === 2 && n[0]!.reduce((s, v, k) => s + v * n[1]![k]!, 0) > 0.94 ? [] : [a, b]));
}
/** 옆들이 도는 쪽: 거울로 놓은 틀에서는 시계 방향이다 */
const turnOf = ({ body: { faces } }: SpaceItem): number => faces[0]!.d[0] * faces[1]!.d[1] - faces[0]!.d[1] * faces[1]!.d[0];
/** 기구를 위에서 본 네모 */
export const outlineOf = ({ body: { faces } }: SpaceItem): P2[] => {
  const [a, b] = [faces[0]!, faces[2]!];
  return [[a.d, a.at, a.u, a.from], [a.d, a.at, a.u, a.to], [b.d, b.at, b.u, b.from], [b.d, b.at, b.u, b.to]].map(([d, at, u, s]) => [(d as P2)[0] * (at as number) + (u as P2)[0] * (s as number), (d as P2)[1] * (at as number) + (u as P2)[1] * (s as number)]);
};
const boundsIn = (i: SpaceItem): number[] => ((b) => [b[0], b[1], i.body.lo, b[2], b[3], i.body.hi])(boxOf(outlineOf(i).flat()));
/** 비워 둘 자리를 위에서 본 네모 */
export const ringOf = (z: SpaceZone): P2[] => ((c) => [c[0]!, c[1]!, c[5]!, c[4]!].map((p): P2 => [p[0], p[1]]))(cornersOf(z));
