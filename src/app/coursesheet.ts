/**
 * 벽 나눔도의 그림과 표(109차, 순수 — DOM 없음): 층마다 벽의 번호를 적은 평면, 벽마다 앞에서 본 나눔(블록, 스터드, 보드의 겹마다), 벽과 층마다의 장수, 자른 크기와 스터드의 길이마다의 수. 놓는 것은 coursejobs.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells.
 *
 * - 자른 장에는 크기마다의 글자(a, b, c …)를 적고, 그 크기와 수는 그림 밑의 표에 있다. 글자가 들어가지 않는 좁은 조각은 글자 없이 긋고 표에만 적는다
 * - 앞면과 뒷면에서 놓은 자리가 같은 겹은 한 그림에 모은다. 뒷면도 앞에서 꿰뚫어 본 그림이다
 * - 용지보다 긴 벽은 그림을 나눠 잇고(어디서 어디까지인지 적는다), 용지에 들지 않는 평면은 그것만 더 작게 그리고 축척을 적는다. 긴 벽 하나 때문에 모든 벽이 작아지지 않게(구멍 도면과 같다). 자른 크기가 많아 칸이 용지보다 높아지면 나머지는 다음 칸에 잇는다
 * - 온 장의 수는 자른 장을 저마다 새 장에서 잘라 낼 때가 아니라 자른 나머지까지 쓸 때의 것이고, 그렇게 어림한 것이라고 적는다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { chainsOf, DIM, type Chains } from './chains';
import { plaque } from './climbmarks';
import { blockOf, boardOf, type CourseUse } from './coursebook';
import { type BreakKind, type CoursePart, type CoursesFound, laidIn, sizesOf, type Tally, tallyOf } from './coursejobs';
import type { Piece, StudKind } from './coursegauge';
import { coordDecimals } from './dxf';
import { isFoot, lengthNumber, sayer, type Say } from './footinch';
import { fmtCount, fmtNum } from './format';
import { drop } from './interiormarks';
import type { JoineryFloor } from './joinery';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { areaOf, loopsIn } from './planarea';
import { clipSegments, type Paced, type PlanCut, type PlanLine } from './plancut';
import { widthOf, type Lettering, type TextLine } from './roomtext';
import { uiText } from './screen';
import { boxOf, type Box } from './shelf';
import { Taken } from './sidetags';
import { tableCells, type Table } from './thermsheet';

/** DXF에 적는 글자: 1:50에서 2 mm */
export const COURSE_PEN: Lettering = { size: 0.5, wide: widthOf };
const LAYER = 'IfcWall';
type P2 = [number, number];
type Sign = NonNullable<PlanCut['signs']>[number];
const BREAK_WORDS: Readonly<Record<BreakKind, string>> = { Column: '기둥', Pile: '말뚝', Beam: '보', Slab: '바닥판', Roof: '지붕', Footing: '기초', Wall: '벽' };
export const USE_WORDS: Readonly<Record<CourseUse, string>> = { block: '블록', board: '스터드와 보드', none: '나누지 않음' };
const STUD_WORDS: Readonly<Record<StudKind, string>> = { end: '벽의 끝', jamb: '개구부의 옆', meet: '만나는 벽의 자리', field: '간격', short: '개구부의 위와 아래' };
const BONDS = { half: '반 장씩 엇갈림', third: '삼분의 일씩 엇갈림', stack: '통줄눈' } as const;
/** 평면을 줄여 보는 배수들, 나눠 그리는 벽의 가장 짧은 토막(m) */
const FOLDS = [1, 2, 4, 5, 10, 20, 40, 100, 200];
const SPLIT = 1.5;
const two = (v: number): string => fmtNum(Number(v.toFixed(2)));
const sizeOf = (p: Piece): [number, number] => [p.box[2] - p.box[0], p.box[3] - p.box[1]];
/** 네모가 아니게 딴 조각인지 */
const notched = (p: Piece): boolean => ((s) => p.area < s[0] * s[1] - 1e-5)(sizeOf(p));
/** a, b … z, aa, ab … */
const letterOf = (i: number): string => (i < 26 ? '' : letterOf(Math.floor(i / 26) - 1)) + String.fromCharCode(97 + (i % 26));

/** 같은 크기로 자른 것들 */
interface Size {
  key: string;
  w: number;
  h: number;
  notched: boolean;
  pieces: Piece[];
}

export class CourseBoard {
  readonly counts: { parts: number; blocks: number; boards: number; cut: number; slim: number; loose: number; /** 시작하는 자리를 옮긴 벽, 천장을 찾지 못한 보드의 면(110차) */ moved: number; topless: number; laid: Record<'block' | 'board', { whole: number; cut: number }> };
  private readonly k: number;
  private readonly say: Say;
  constructor(readonly found: CoursesFound, private readonly unit: ModelIndexData['lengthUnit']) {
    const k = (this.k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1);
    const words = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (row, total) => words(row.map((v) => v / k), total === undefined ? total : total / k);
    const all = found.parts.map((p) => ({ use: p.use, t: this.tally(p) }));
    const sum = (of: (t: Tally) => number, use?: CourseUse): number => all.reduce((s, x) => s + (use && x.use !== use ? 0 : of(x.t)), 0);
    const laid = (use: CourseUse): { whole: number; cut: number } => ({ whole: sum((t) => t.whole, use), cut: sum((t) => t.cut, use) });
    this.counts = { parts: found.parts.length, blocks: found.parts.filter((p) => p.blocks).length, boards: found.parts.filter((p) => p.boards).length, cut: sum((t) => t.cut), laid: { block: laid('block'), board: laid('board') }, slim: sum((t) => t.slim), loose: found.parts.reduce((s, p) => s + this.loose(p), 0), moved: found.parts.filter((p) => p.start).length, topless: found.parts.reduce((s, p) => s + (p.caps ?? []).filter((c) => !c).length, 0) };
  }
  one(v: number): string {
    return this.say([v])[0]!;
  }
  private size([w, h]: readonly [number, number]): string {
    return `${this.one(w)} × ${this.one(h)}`;
  }
  private get long(): string {
    return isFoot(this.k) ? 'ft-in' : this.unit.name;
  }
  private tally(p: CoursePart): Tally {
    return tallyOf(laidIn(p), this.found.set.least);
  }
  private loose(p: CoursePart): number {
    return (p.boards ?? []).reduce((s, b) => s + b.laid.loose.length, 0);
  }
  private floorName(f: JoineryFloor | null): string {
    return f?.name ?? uiText('층 없음');
  }
  /** 두 판을 견줄 때: 벽마다 무엇을 몇 장 */
  totals(): { id: ExpressId; floor: string; name: string; text: string }[] {
    return this.found.parts.map((p) => ((t) => ({ id: p.body.id, floor: p.floor?.name ?? '', name: [this.floorName(p.floor), `${uiText('벽')} ${p.no}`].join(' · '), text: `${uiText('온 장')} ${fmtCount(t.whole)} · ${uiText('자른 장')} ${fmtCount(t.cut)}${p.frame ? ` · ${uiText('스터드')} ${fmtCount(p.frame.studs.length)}` : ''}` }))(this.tally(p)));
  }
  /** 자른 것들을 크기마다. 많은 것부터 */
  private sizes(laid: readonly { pieces: readonly Piece[] }[]): Size[] {
    const by = new Map<string, Size>();
    for (const p of laid.flatMap((l) => l.pieces)) {
      if (p.whole) continue;
      const [w, h] = sizeOf(p);
      const cut = notched(p);
      const key = `${this.size([w, h])}${cut ? ' *' : ''}`;
      const own = by.get(key);
      own ? own.pieces.push(p) : by.set(key, { key, w, h, notched: cut, pieces: [p] });
    }
    return [...by.values()].sort((a, b) => b.pieces.length - a.pieces.length || b.w * b.h - a.w * a.h);
  }
  /** 온 장의 이름: 「블록 390 × 190」 */
  private stock(use: 'block' | 'board'): string {
    const { set } = this.found;
    const [b, s] = [blockOf(set), boardOf(set)];
    return use === 'block' ? `${uiText('블록')} ${b ? this.size([b.w, b.h]) : ''}` : `${uiText('보드')} ${s ? this.size([s.w, s.h]) : ''}`;
  }

  notes(): string[] {
    const u = uiText;
    const n = fmtCount;
    const { found: { site, set, uses, blank, failed, parts }, counts } = this;
    const [b, s] = [blockOf(set), boardOf(set)];
    const zones = parts.some((p) => p.use === 'block' && parts.some((o) => o !== p && o.use === 'block'));
    const bodies = [...new Set(parts.filter((p) => p.use === 'block').map((p) => p.body))];
    const guessed = [...uses].filter(([k, x]) => !x.said && x.use !== 'none' && parts.some((p) => p.body.kind === k)).map(([k]) => k.mark);
    return [
      u('벽을 앞에서 본 그림입니다. 가로에 가까운 벽은 도면의 아래에서, 세로에 가까운 벽은 오른쪽에서 보았고, 평면에서 번호의 뾰족한 쪽이 보는 방향입니다.'),
      ...(b && counts.blocks ? [[`${u('블록')} ${this.size([b.w, b.h])}`, ...(b.joint ? [`${u('줄눈')} ${this.one(b.joint)}`] : []), u(BONDS[b.bond]), u(set.right ? '오른쪽 끝에서 시작' : '왼쪽 끝에서 시작'), ...(b.lintel ? [`${u('인방')} ${this.one(b.lintel)}${b.bear ? ` (${u('물림')} ${this.one(b.bear)})` : ''}`] : [])].join(' · ')] : []),
      ...(s && counts.boards ? [[`${u('스터드의 간격')} ${this.one(s.gap)}`, `${u('폭')} ${this.one(s.stud)}`, `${u('보드')} ${this.size([s.w, s.h])}`, u(s.lie ? '눕혀 붙임' : '세워 붙임'), u(s.sides === 1 ? '한 면' : '두 면'), u(`${n(s.plies)}겹`), u(set.right ? '오른쪽 끝에서 시작' : '왼쪽 끝에서 시작')].join(' · ')] : []),
      u('크기와 간격은 사용자가 넣은 값입니다. 앱은 제품의 치수를 정하지 않고, 어느 규격에 맞는지도 말하지 않습니다.'),
      ...(counts.cut ? [u('자른 장에 드는 온 장은 자른 나머지까지 앞에서부터 채워 쓴 어림입니다. 가장 적은 수가 아닐 수 있고, 톱날의 폭과 깨지는 것은 넣지 않았습니다. *는 네모가 아니게 딴 조각입니다.')] : []),
      ...(zones ? [u('블록 벽끼리 만나는 자리는 켜마다 번갈아 쌓은 것으로 세었습니다. 켜가 적힌 벽은 블록 켜의 자리와 두께로 재고 미장의 자리에는 쌓지 않았습니다. 켜가 적히지 않은 벽은 벽 전체의 두께입니다.')] : []),
      ...((v) => (zones && v ? [u(`켜의 자리를 알 수 없어 벽 전체의 두께로 잰 블록 벽 ${n(v)}개`)] : []))(bodies.filter((x) => x.vague).length),
      ...((v) => (v ? [u(`블록 켜가 둘 이상이라 두꺼운 켜 하나만 놓은 벽 ${n(v)}개`)] : []))(bodies.filter((x) => x.twin).length),
      ...(counts.moved ? [u(`좁은 조각이 줄게 시작하는 자리를 옮긴 벽 ${n(counts.moved)}개: 어디서 시작하는지는 비고에 있습니다.`)] : []),
      ...(set.ceil && counts.boards ? [u('보드는 그 면의 천장까지만 붙였습니다. 천장이 없는 데는 벽의 위까지입니다. 스터드는 벽의 위까지 섭니다.')] : []),
      ...(counts.boards ? [u('세로 이음이 스터드에 걸리는지만 보았습니다. 가로 이음의 뒤는 보지 않았습니다. 뒷면도 앞에서 꿰뚫어 본 그림입니다.')] : []),
      ...(parts.some((p) => p.breaks.length) ? [u('기둥이나 보, 바닥판이나 다른 벽이 벽을 끊은 자리에는 그 이름을 적고 치수를 넣었습니다. 글이 들어가지 않는 좁은 자리는 표의 비고에만 있습니다.')] : []),
      ...([...this.found.plans.values()].some((l) => l.some((w) => w.post)) ? [u('평면에서 ×를 그은 것은 벽을 끊거나 벽의 끝에 선 기둥입니다.')] : []),
      ...(parts.some((p) => p.body.bent) ? [u('굽거나 꺾인 벽은 두께의 가운데를 따라 편 그림입니다.')] : []),
      ...(guessed.length ? [`${u('무엇으로 나눌지를 재료와 타입의 이름으로 고른 벽 종류:')} ${guessed.join(' · ')}`] : []),
      ...(blank.block ? [u(`블록의 크기를 넣지 않아 나누지 않은 벽 ${n(blank.block)}개`)] : []),
      ...(blank.board ? [u(`스터드의 간격이나 보드의 크기를 넣지 않아 나누지 않은 벽 ${n(blank.board)}개`)] : []),
      ...(site.odd.length ? [u(`형상이 없거나 기울었거나 두께가 고르지 않아 펴지 못한 벽 ${n(site.odd.length)}개`)] : []),
      ...(failed.length ? [u(`셈하지 못한 벽 ${n(failed.length)}개`)] : []),
      ...(site.open ? [u(`형상이 닫혀 있지 않아 벽에서 빼지 못한 기둥과 보와 바닥판 ${n(site.open)}개`)] : []),
      ...(site.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.mute.join(' · ')}`] : []),
    ];
  }

  /** 층과 온 장의 갈래마다 모은 것 */
  private floors(): { floor: JoineryFloor | null; use: 'block' | 'board'; parts: CoursePart[] }[] {
    const by = new Map<string, { floor: JoineryFloor | null; use: 'block' | 'board'; parts: CoursePart[] }>();
    for (const p of this.found.parts) ((k) => (by.get(k) ?? by.set(k, { floor: p.floor, use: p.use, parts: [] }).get(k)!).parts.push(p))(`${p.floor?.key ?? ''} ${p.use}`);
    return [...by.values()];
  }
  private remark(p: CoursePart, t: Tally): string {
    const { set } = this.found;
    const { least } = set;
    const loose = this.loose(p);
    const cut = new Map<string, number>();
    for (const { kind, box } of p.breaks) ((k) => cut.set(k, (cut.get(k) ?? 0) + 1))(`${uiText(BREAK_WORDS[kind])} ${this.size([box[2] - box[0], box[3] - box[1]])}`);
    return [
      ...(cut.size ? [`${uiText('벽을 끊은 것:')} ${[...cut].map(([k, v]) => (v > 1 ? `${k} (${fmtCount(v)})` : k)).join(', ')}`] : []),
      ...(t.slim ? [uiText(`${this.one(least!)}보다 좁은 조각 ${fmtCount(t.slim)}개`)] : []),
      ...(loose ? [uiText(`스터드에 걸리지 않는 이음 ${fmtCount(loose)}곳`)] : []),
      ...(p.start ? [!p.start.off ? uiText(p.start.right ? '오른쪽 끝에서 시작' : '왼쪽 끝에서 시작') : uiText(p.start.right ? `오른쪽 끝에서 ${this.one(p.start.off)}에 첫 온 장` : `왼쪽 끝에서 ${this.one(p.start.off)}에 첫 온 장`)] : []),
      ...(p.caps ?? []).map((c, i) => `${uiText(i ? '뒷면' : '앞면')}: ${c ? `${uiText('천장까지')} ${this.one(c.lo)}${c.hi - c.lo > 5e-4 ? ` ~ ${this.one(c.hi)}` : ''}${c.bare ? ` (${uiText('천장이 없는 데 있음')})` : ''}` : uiText('천장이 없음')}`),
      ...(p.body.bent ? [uiText('굽은 벽')] : []),
    ].join(' · ');
  }
  tables(): Table[] {
    const u = uiText;
    const n = fmtCount;
    const { found } = this;
    const { parts, set } = found;
    const wall = (list: readonly CoursePart[]): string => [...new Set(list.map((p) => p.no))].join(' · ');
    const floors = this.floors();
    const sums = floors.map((f) => ({ f, t: tallyOf(f.parts.flatMap(laidIn), set.least) }));
    const need = (t: Tally): number => t.whole + t.reuse;
    const all = (['block', 'board'] as const).flatMap((use) => ((l) => (l.length > 1 ? [{ use, t: tallyOf(l.flatMap((s) => s.f.parts.flatMap(laidIn)), set.least), walls: l.reduce((s, x) => s + x.f.parts.length, 0) }] : []))(sums.filter((s) => s.f.use === use)));
    const row = (name: string, use: 'block' | 'board', walls: number, t: Tally): string[] => [name, this.stock(use), n(walls), n(t.whole), n(t.cut), n(t.reuse), n(need(t)), set.more ? n(Math.ceil(need(t) * (1 + set.more / 100) - 1e-9)) : ''];
    const cuts = (['block', 'board'] as const).flatMap((use) => {
      const own = parts.filter((p) => p.use === use);
      const by = new Map<string, { size: Size; walls: CoursePart[] }>();
      for (const p of own) for (const s of this.sizes(laidIn(p))) ((o) => (o ? (o.size.pieces.push(...s.pieces), o.walls.push(p)) : by.set(s.key, { size: { ...s, pieces: [...s.pieces] }, walls: [p] })))(by.get(s.key));
      return [...by.values()].sort((a, b) => b.size.pieces.length - a.size.pieces.length || b.size.w - a.size.w).map(({ size, walls }) => [this.stock(use), size.key, n(size.pieces.length), wall(walls)]);
    });
    const studs = new Map<string, { long: number; count: number; walls: CoursePart[] }>();
    for (const p of parts) for (const s of p.frame?.studs ?? []) ((k) => ((o) => (o.count++, o.walls.push(p)))(studs.get(k) ?? studs.set(k, { long: s.hi - s.lo, count: 0, walls: [] }).get(k)!))(this.one(s.hi - s.lo));
    const lintels = new Map<string, { count: number; long: number; walls: CoursePart[] }>();
    for (const p of parts) for (const l of p.blocks?.lintels ?? []) ((k) => ((o) => (o.count++, o.walls.push(p)))(lintels.get(k) ?? lintels.set(k, { count: 0, long: l[2] - l[0], walls: [] }).get(k)!))(this.one(l[2] - l[0]));
    const longest = <T extends { long: number }>(l: Iterable<[string, T]>): [string, T][] => [...l].sort((a, b) => b[1].long - a[1].long);
    return [
      {
        mark: u('벽마다의 나눔'), count: u(`모두 ${n(parts.length)}개`),
        heads: [u('벽'), u('층'), u('벽 종류'), u('무엇으로'), `${u('길이')} (${this.long})`, `${u('높이')} (${this.long})`, `${u('개구부를 뺀 넓이')} (m²)`, u('온 장'), u('자른 장'), `${u('가장 좁은 조각')} (${this.long})`, u('스터드'), u('비고')],
        rows: parts.map((p) => ((t, s) => [p.no, this.floorName(p.floor), p.body.kind.mark, u(USE_WORDS[p.use]), this.one(s.long), this.one(s.tall), two(s.area), n(t.whole), n(t.cut), t.least === undefined ? '-' : this.one(t.least), p.frame ? n(p.frame.studs.length) : '', this.remark(p, t)])(this.tally(p), sizesOf(p))),
      },
      {
        mark: u('층마다의 장수'), count: '',
        heads: [u('층'), u('온 장의 크기'), u('벽의 수'), u('온 장'), u('자른 장'), u('자른 장에 드는 온 장'), u('모두'), set.more ? u(`더 살 몫 ${fmtNum(set.more)} %까지`) : u('더 살 몫')],
        rows: [...sums.map(({ f, t }) => row(this.floorName(f.floor), f.use, f.parts.length, t)), ...all.map((x) => row(u('모든 층'), x.use, x.walls, x.t))],
      },
      ...(cuts.length ? [{ mark: u('자른 크기마다'), count: '', heads: [u('온 장의 크기'), `${u('자른 크기')} (${this.long})`, u('개수'), u('벽')], rows: cuts }] : []),
      ...(studs.size ? [{ mark: u('스터드의 길이마다'), count: u(`모두 ${n([...studs.values()].reduce((s, x) => s + x.count, 0))}개`), heads: [`${u('길이')} (${this.long})`, u('개수'), u('벽')], rows: longest(studs).map(([k, x]) => [k, n(x.count), wall(x.walls)]) }] : []),
      ...(studs.size ? [{ mark: u('러너의 길이'), count: '', heads: [u('층'), `${u('길이')} (m)`], rows: floors.filter((f) => f.use === 'board').map((f) => [this.floorName(f.floor), two(f.parts.reduce((s, p) => s + p.frame!.runner, 0))]) }] : []),
      ...(lintels.size ? [{ mark: u('인방의 길이마다'), count: '', heads: [`${u('길이')} (${this.long})`, u('개수'), u('벽')], rows: longest(lintels).map(([k, x]) => [k, n(x.count), wall(x.walls)]) }] : []),
    ];
  }

  private get id(): ExpressId {
    return this.found.parts[0]!.body.id;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const plans = new Map<string, CoursePart[]>();
    for (const p of this.found.parts) ((k) => (plans.get(k) ?? plans.set(k, []).get(k)!).push(p))(p.floor?.key ?? '');
    return [
      ...[...plans.values()].map((list): Cell => {
        let out!: Cell;
        for (const f of FOLDS) {
          const count = [uiText(`모두 ${fmtCount(list.length)}개`), ...(f > 1 ? [`${uiText('축척')} 1:${Math.round(pen.size * 80 * f)}`] : [])].join(' · ');
          out = kindCell({ id: this.id, layer: LAYER, plate: (...at) => plaque(...at), mark: this.floorName(list[0]!.floor), count, rows: [], heads: [], lines: [], art: this.plan(list, pen, f) }, pen);
          if (out.w <= room.w && out.head + out.tall + out.foot <= room.h) break;
        }
        return out;
      }),
      ...this.found.parts.flatMap((p) => this.views(p, pen, room)),
      ...tableCells(this.tables(), { id: this.id, layer: LAYER }, pen, room),
    ];
  }

  /** 한 층의 평면(f배로 줄여): 벽의 자리와 번호 */
  private plan(list: readonly CoursePart[], pen: Lettering, f: number): KindCell['art'] {
    const t = DIM * pen.size;
    const { floor } = list[0]!;
    const small = (l: readonly number[]): number[] => l.map((v) => v / f);
    const walls = (this.found.plans.get(floor?.key ?? '') ?? []).map((w) => ({ ...w, segs: small(w.segs) }));
    const own = new Set(list.map((p) => p.body.id));
    // 나누는 벽의 층에 선 것만
    const [x0, y0, x1, y1] = [...walls.filter((w) => own.has(w.id)).map((w) => boxOf(w.segs)), ...list.flatMap((p) => p.body.legs.map((l): Box => boxOf(small([...l.p, l.p[0] + l.u[0] * l.long, l.p[1] + l.u[1] * l.long]))))].reduce<Box>((m, b) => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    const pad = 4.5 * t;
    return {
      wide: x1 - x0 + 2 * pad, high: y1 - y0 + 2 * pad, below: 0, over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
        const go = (p: readonly number[]): number[] => p.map((v, i) => v + (i % 2 ? dy : dx));
        const taken = new Taken(6 * t);
        for (const w of walls) {
          const b = boxOf(w.segs);
          if (b[0] > x1 + 0.5 || b[2] < x0 - 0.5 || b[1] > y1 + 0.5 || b[3] < y0 - 0.5) continue;
          const loops = loopsIn(w.segs);
          // 네모난 기둥에는 맞은 귀를 잇는 ×
          const crossed = w.post ? loops.flatMap((l) => (l.length === 8 ? [[l[0]!, l[1]!, l[4]!, l[5]!], [l[2]!, l[3]!, l[6]!, l[7]!]] : [])) : [];
          (own.has(w.id) ? sheet.elements : (sheet.beyond ??= [])).push({ id: w.id, layer: w.post ?? LAYER, lines: [...loops.map((l): PlanLine => ({ points: go(l), closed: true })), ...crossed.map((l): PlanLine => ({ points: go(l), closed: false }))] });
          for (let k = 0; k + 3 < w.segs.length; k += 4) taken.line([w.segs[k]!, w.segs[k + 1]!], [w.segs[k + 2]!, w.segs[k + 3]!]);
        }
        const said: Sign = { id: this.id, layer: LAYER, lines: [], texts: [] };
        for (const p of list) {
          const { legs, band } = p.body;
          const wide = pen.wide(p.no) * t;
          const r = Math.max(wide / 2 + t * 0.35, t * 0.85);
          let best: { at: P2; way: P2; cost: number } | null = null;
          for (const [i, part] of [0.5, 0.35, 0.65, 0.2, 0.8].entries()) {
            const all = legs.at(-1)!.from + legs.at(-1)!.long;
            const leg = legs.find((l) => l.from + l.long >= all * part) ?? legs.at(-1)!;
            const s = all * part - leg.from;
            const n: P2 = [leg.u[1], 0 - leg.u[0]];
            for (const [j, far] of [0.2, 1.2, 2.4].entries()) {
              const d = band[1] / f + far * t + r * Math.SQRT2;
              const at: P2 = [(leg.p[0] + leg.u[0] * s) / f + n[0] * d, (leg.p[1] + leg.u[1] * s) / f + n[1] * d];
              const q = [[at[0] - r, at[1] - r], [at[0] + r, at[1] - r], [at[0] + r, at[1] + r], [at[0] - r, at[1] + r]] as P2[];
              const cost = i + j + (taken.said(q) ? 100 : 0) + (taken.drawn(q, (l) => Math.max(l[0]!, l[2]!) > q[0]![0] && Math.min(l[0]!, l[2]!) < q[1]![0] && Math.max(l[1]!, l[3]!) > q[0]![1] && Math.min(l[1]!, l[3]!) < q[2]![1]) ? 20 : 0);
              if (!best || cost < best.cost) best = { at, way: [0 - n[0], 0 - n[1]], cost };
            }
          }
          const { at, way } = best!;
          const o: P2 = [at[0] + dx, at[1] + dy];
          said.lines.push(drop(o[0], o[1], wide, t, way));
          said.texts.push({ text: p.no, x: o[0], y: o[1], height: t, width: wide });
          taken.text([[at[0] - r, at[1] - r], [at[0] + r, at[1] - r], [at[0] + r, at[1] + r], [at[0] - r, at[1] + r]]);
        }
        sheet.signs!.push(said);
      },
    };
  }

  /** 벽 하나의 그림들: 블록 하나, 또는 스터드와 보드의 겹들 */
  private views(p: CoursePart, pen: Lettering, room: Room): Cell[] {
    const u = uiText;
    const n = fmtCount;
    const { kind } = p.body;
    const head = [this.floorName(p.floor), [kind.mark, kind.type].filter(Boolean).join(' ')].join(' · ');
    const t = DIM * pen.size;
    /** 그림들(나눈 벽이면 여럿)과 그 밑의 표. 표는 첫 칸에 두고, 용지보다 높으면 다음 칸에 잇는다 */
    const cell = (what: string, count: string, sizes: readonly Size[], rest: Pick<KindCell, 'heads' | 'lines'> | null, across: readonly number[], inner: (put: Put) => void, ups: readonly number[] = []): Cell[] => {
      const heads = rest?.heads ?? (sizes.length ? [u('표시'), `${u('자른 크기')} (${this.long})`, u('개수')] : []);
      const lines = rest?.lines ?? sizes.map((s, i) => ({ words: [letterOf(i), s.key, n(s.pieces.length)] }));
      const mark = `${u('벽')} ${p.no}${what ? ` · ${what}` : ''}`;
      const more = `${mark} ${u('(이어서)')}`;
      const one = (over: Partial<KindCell>): Cell => kindCell({ id: p.body.id, layer: LAYER, plate: (...at) => plaque(...at), mark, count, rows: [head], heads: [], lines: [], art: null, ...over }, pen);
      const arts = this.faces(p, pen, across, inner, room, ups);
      const high = ({ head: a, tall, foot }: Cell): number => a + tall + foot;
      const bare = high(one({ heads, art: arts[0]!.art, rows: [head, ...arts[0]!.rows] }));
      const first = Math.max(0, Math.min(lines.length, Math.floor((room.h - bare) / (1.75 * t))));
      const most = Math.max(4, Math.floor(room.h / t / 1.75 - 8));
      const rest_ = lines.slice(first);
      return [
        ...arts.map(({ art, rows }, i) => one({ art, rows: [head, ...rows], ...(i ? { mark: more, count: '' } : first || !lines.length ? { heads: lines.length ? heads : [], lines: lines.slice(0, first) } : {}) })),
        ...Array.from({ length: Math.ceil(rest_.length / most) }, (_, i) => one({ mark: more, count: '', rows: [], heads, lines: rest_.slice(i * most, (i + 1) * most) })),
      ];
    };
    const count = (t: Tally): string => `${u('온 장')} ${n(t.whole)} · ${u('자른 장')} ${n(t.cut)}`;
    if (p.blocks) {
      const sizes = this.sizes([p.blocks]);
      return cell('', count(this.tally(p)), sizes, null, this.edges(p), (put) => (this.torn(p, put, pen), this.pieces(p.blocks!.pieces, sizes, put, pen, p.blocks!.lintels)));
    }
    const { studs } = p.frame!;
    const lengths = new Map<string, number>();
    for (const s of [...studs].sort((a, b) => b.hi - b.lo - a.hi + a.lo)) ((k) => lengths.set(k, (lengths.get(k) ?? 0) + 1))(this.one(s.hi - s.lo));
    // 놓은 자리가 같은 겹끼리
    const same = new Map<string, NonNullable<CoursePart['boards']>>();
    for (const b of p.boards!) ((k) => (same.get(k) ?? same.set(k, []).get(k)!).push(b))(`${(b.side + b.ply) % 2} ${b.cap}`);
    const centers = [...new Set(studs.map((s) => Math.round(((s.a + s.b) / 2) * 1e4) / 1e4))].sort((a, b) => a - b);
    return [
      ...cell(u('스터드'), u(`모두 ${n(studs.length)}개`), [], { heads: [`${u('길이')} (${this.long})`, u('개수')], lines: [...lengths].map(([k, v]) => ({ words: [k, n(v)] })) }, [0, ...centers, p.box[2]], (put) => (this.torn(p, put, pen), studs.forEach((s) => put.thin([s.a, s.lo, s.b, s.lo, s.b, s.hi, s.a, s.hi], true)))),
      ...[...same.values()].flatMap((l) => {
        const sizes = this.sizes([l[0]!.laid]);
        return cell(l.map((b) => `${u(b.side ? '뒷면' : '앞면')} ${u(`${n(b.ply + 1)}겹째`)}`).join(' · '), count(tallyOf([l[0]!.laid])), sizes, null, this.edges(p), (put) => (this.torn(p, put, pen), this.pieces(l[0]!.laid.pieces, sizes, put, pen, []), l[0]!.laid.loose.forEach(([s, lo, hi]) => put.bold([s, lo, s, hi]))), ((c) => (c ? [c.lo, c.hi].filter((v) => v < p.box[3] - 1e-3) : []))(p.caps?.[l[0]!.side]));
      }),
    ];
  }
  /** 가로 치수를 잴 자리: 양 끝과 개구부의 옆과 벽을 끊은 것의 옆 */
  private edges({ box, holes, breaks }: CoursePart): number[] {
    return [0, ...[...holes, ...breaks.map((b) => b.box)].flatMap((h) => [h[0], h[2]]), box[2]];
  }
  /** 벽을 끊은 것들: 옅은 둘레와 이름. 눕혀 들어가지 않으면 세워 적는다 */
  private torn({ breaks }: CoursePart, put: Put, pen: Lettering): void {
    const t = DIM * pen.size;
    for (const { kind, box: [x0, y0, x1, y1], segs } of breaks) {
      for (const l of loopsIn(segs)) put.thin(l, true);
      const text = uiText(BREAK_WORDS[kind]);
      const wide = (pen.wide(text) + 0.6) * t;
      const [w, h] = [x1 - x0, y1 - y0];
      const turn = wide <= w && 1.4 * t <= h ? 0 : wide <= h && 1.4 * t <= w ? 90 : null;
      if (turn !== null) put.text(text, (x0 + x1) / 2, (y0 + y1) / 2, turn);
    }
  }
  private pieces(list: readonly Piece[], sizes: readonly Size[], put: Put, pen: Lettering, lintels: readonly Box[]): void {
    const t = DIM * pen.size;
    const marks = new Map(sizes.flatMap((s, i) => s.pieces.map((p) => [p, letterOf(i)] as const)));
    for (const p of list) {
      for (const l of p.loops) put.thin(l, true);
      const mark = marks.get(p);
      if (!mark) continue;
      const [w, h] = sizeOf(p);
      const wide = pen.wide(mark) * t;
      // 딴 조각이면 상자의 가운데가 빈 데일 수 있다: 귀마다 놓아 본다
      const [cx, cy] = [(p.box[0] + p.box[2]) / 2, (p.box[1] + p.box[3]) / 2];
      const spots: P2[] = [[cx, cy], ...([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, j]): P2 => [cx + i * (w / 2 - wide / 2 - 0.2 * t), cy + j * (h / 2 - 0.7 * t)])];
      const inside = (x: number, y: number): boolean => p.loops.reduce((n, l) => n + Number(oddAt(l, x, y)), 0) % 2 === 1;
      const spot = wide + 0.3 * t <= w && 1.2 * t <= h ? spots.find(([x, y]) => [-1, 1].every((i) => [-1, 1].every((j) => inside(x + (i * wide) / 2, y + j * 0.5 * t)))) : undefined;
      if (spot) put.text(mark, ...spot);
    }
    for (const l of lintels) {
      put.bold([l[0], l[1], l[2], l[1], l[2], l[3], l[0], l[3], l[0], l[1]]);
      const text = uiText('인방');
      if (pen.wide(text) * t < l[2] - l[0] && 1.2 * t <= l[3] - l[1]) put.text(text, (l[0] + l[2]) / 2, (l[1] + l[3]) / 2);
    }
  }
  /** 앞에서 본 그림들: 용지보다 긴 벽이면 고르게 나눈다. rows는 그 토막이 어디에서 어디까지인지 */
  private faces(p: CoursePart, pen: Lettering, across: readonly number[], inner: (put: Put) => void, room: Room, ups: readonly number[]): { art: KindCell['art']; rows: string[] }[] {
    const [, , w] = p.box;
    const t = DIM * pen.size;
    const whole = this.face(p, pen, across, inner, [0, w], ups);
    // 칸의 둘레와 떼어 적은 치수의 자리를 남긴다
    const most = room.w - (whole.wide - w) - 1.3 * t;
    if (whole.wide + 1.2 * t <= room.w || most < SPLIT) return [{ art: whole, rows: [] }];
    const n = Math.ceil(w / most);
    return Array.from({ length: n }, (_, i) => ((a, b) => ({ art: this.face(p, pen, [a, ...across.filter((s) => s > a + 1e-3 && s < b - 1e-3), b], inner, [a, b], ups), rows: [uiText(`왼쪽 끝에서 ${this.one(a)} ~ ${this.one(b)}`)] }))((w * i) / n, (w * (i + 1)) / n));
  }
  /** 그림 하나의 틀(s의 from에서 to까지): 벽의 둘레와 치수 줄. inner가 속을 그린다 */
  private face(p: CoursePart, pen: Lettering, across: readonly number[], inner: (put: Put) => void, [from, to]: readonly [number, number], ups: readonly number[]): NonNullable<KindCell['art']> {
    const { id } = p.body;
    const [, , whole, h] = p.box;
    const w = to - from;
    const cut = from > 0 || to < whole;
    /** 이 토막에 든 데만 */
    const kept = (l: readonly number[], closed: boolean): PlanLine[] => {
      if (!cut) return [{ points: [...l], closed }];
      const b = boxOf(l);
      if (b[0] >= to || b[2] <= from) return [];
      if (b[0] >= from && b[2] <= to) return [{ points: [...l], closed }];
      const segs = l.flatMap((_, i) => (i % 2 || (!closed && i + 2 >= l.length) ? [] : [l[i]!, l[i + 1]!, l[(i + 2) % l.length]!, l[(i + 3) % l.length]!]));
      const got = clipSegments(segs, [from, -1e4, to, 1e4]);
      return Array.from({ length: got.length / 4 }, (_, i) => ({ points: got.slice(i * 4, i * 4 + 4), closed: false }));
    };
    const marks = (l: readonly number[]): { t: number; w: number }[] => [...l].sort((a, b) => a - b).filter((v, i, all) => !i || v - all[i - 1]! > 1e-3).map((t) => ({ t, w: 0 }));
    const chain = (n: P2, l: readonly number[]): Chains => chainsOf({ n, u: n[0] ? [0, 1] : [1, 0] }, marks(l), this.say, pen);
    const [low, side] = [chain([0, -1], across.map((s) => s - from)), chain([-1, 0], [0, ...[...p.holes, ...p.breaks.map((b) => b.box)].flatMap((o) => [o[1], o[3]]), ...ups, h])];
    const [left, right] = [Math.min(low.lo, 0 - side.depth), Math.max(w, low.hi)];
    const [under, over] = [0 - Math.min(side.lo, 0 - low.depth), Math.max(0, side.hi - h)];
    return {
      wide: right - left, high: h, below: under, over,
      draw: (sheet, x, base, room): void => {
        const dx = x + (room - (right - left)) / 2 - left;
        const go = (l: readonly number[]): number[] => l.map((v, i) => v + (i % 2 ? base : dx));
        const own = (l: readonly number[], closed: boolean): PlanLine[] => kept(l, closed).map((x) => ({ points: x.points.map((v, i) => v + (i % 2 ? base : dx - from)), closed: x.closed }));
        const said: Sign = { id, layer: LAYER, lines: [], texts: [] };
        const bold: Sign = { id, layer: LAYER, lines: [], texts: [], bold: true };
        const thin: PlanLine[] = [];
        const t = DIM * pen.size;
        const put: Put = {
          thin: (l, closed = false) => void thin.push(...own(l, closed)),
          bold: (l) => void bold.lines.push(...own(l, false)),
          text: (text, cx, cy, turn = 0) => void (cx > from && cx < to && said.texts.push({ text, x: cx + dx - from, y: cy + base, height: t, width: pen.wide(text) * t, ...(turn ? { turn } : {}) })),
        };
        inner(put);
        sheet.elements.push({ id, layer: LAYER, lines: loopsIn(p.segs).flatMap((l) => own(l, true)) });
        // 그림을 나눈 데는 파선이다: 벽의 끝이 아니다
        if (cut) (sheet.overhead ??= []).push({ id, layer: LAYER, lines: [...(from > 0 ? [from] : []), ...(to < whole ? [to] : [])].map((s): PlanLine => ({ points: go([s - from, 0, s - from, h]), closed: false })) });
        (sheet.beyond ??= []).push({ id, layer: LAYER, lines: thin });
        const dims: Sign = { id, layer: LAYER, lines: [], texts: [] };
        for (const c of [low, side]) c.draw(0, false, (...q) => void dims.lines.push({ points: go(q.flat()), closed: false }), (l: TextLine) => void dims.texts.push({ ...l, x: l.x + dx, y: l.y + base }));
        sheet.signs!.push(said, ...(bold.lines.length ? [bold] : []));
        sheet.tags!.push(dims);
      },
    };
  }

  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen, room), { id: this.id, layer: LAYER, notes: this.notes() }, this.k, pen, room);
  }

  /** CSV: 벽마다, 층마다, 자른 장마다, 스터드마다, 인방마다 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { k, found } = this;
    const { set, parts } = found;
    const unit = isFoot(k) ? 'ft' : this.unit.name;
    const len = (v: number | undefined): number | null => (v === undefined ? null : lengthNumber(v / k, k, Math.max(0, coordDecimals(k) - 1)));
    const real = (v: number, d = 3): number => Number(v.toFixed(d));
    type Row = (string | number | null)[];
    const heads = [u('구분'), u('벽'), u('건물'), u('층'), u('벽 종류'), u('무엇으로'), u('면과 겹'), u('켜나 줄'), `${u('왼쪽 끝에서')} (${unit})`, `${u('밑에서')} (${unit})`, `${u('길이나 폭')} (${unit})`, `${u('높이')} (${unit})`, `${u('넓이')} (m²)`, u('온 장'), u('자른 장'), u('자른 장에 드는 온 장'), u('모두'), u('더 살 몫까지'), `${u('가장 좁은 조각')} (${unit})`, u('스터드'), `${u('러너의 길이')} (m)`, u('비고')];
    const house = (f: JoineryFloor | null): [string, string] => [f?.house ?? '', !f ? '' : f.house && f.name.startsWith(`${f.house} · `) ? f.name.slice(f.house.length + 3) : f.name];
    const need = (t: Tally): (number | null)[] => [t.whole, t.cut, t.reuse, t.whole + t.reuse, set.more ? Math.ceil((t.whole + t.reuse) * (1 + set.more / 100) - 1e-9) : null, len(t.least)];
    const none = (n: number): null[] => Array.from({ length: n }, () => null);
    const lead = (kind: string, p: CoursePart): Row => [u(kind), p.no, ...house(p.floor), p.body.kind.mark, u(USE_WORDS[p.use])];
    const where = (b: { side: number; ply: number } | null): string => (b ? `${u(b.side ? '뒷면' : '앞면')} ${b.ply + 1}` : '');
    const cut = (p: CoursePart, b: { side: number; ply: number } | null, list: readonly Piece[]): Row[] => list.flatMap((q) => (q.whole ? [] : [[...lead('자른 장', p), where(b), q.row + 1, len(q.box[0]), len(q.box[1]), len(q.box[2] - q.box[0]), len(q.box[3] - q.box[1]), real(q.area), ...none(8), notched(q) ? u('네모가 아니게 땀') : '']]));
    return [
      heads,
      ...parts.map((p): Row => ((t, s) => [...lead('벽마다', p), '', null, null, null, len(s.long), len(s.tall), real(s.area), ...need(t), p.frame ? p.frame.studs.length : null, p.frame ? real(p.frame.runner) : null, this.remark(p, t)])(this.tally(p), sizesOf(p))),
      ...this.floors().map((f): Row => [u('층마다'), '', ...house(f.floor), '', u(USE_WORDS[f.use]), '', null, null, null, null, null, real(f.parts.reduce((s, p) => s + sizesOf(p).area, 0)), ...need(tallyOf(f.parts.flatMap(laidIn), set.least)), f.use === 'board' ? f.parts.reduce((s, p) => s + p.frame!.studs.length, 0) : null, f.use === 'board' ? real(f.parts.reduce((s, p) => s + p.frame!.runner, 0)) : null, '']),
      ...parts.flatMap((p) => (p.blocks ? cut(p, null, p.blocks.pieces) : p.boards!.flatMap((b) => cut(p, b, b.laid.pieces)))),
      ...parts.flatMap((p) => p.breaks.map(({ kind, box: [x0, y0, x1, y1], segs }): Row => [...lead('벽을 끊은 것', p), '', null, len(x0), len(y0), len(x1 - x0), len(y1 - y0), real(areaOf(segs)), ...none(8), u(BREAK_WORDS[kind])])),
      ...parts.flatMap((p) => (p.frame?.studs ?? []).map((s): Row => [...lead('스터드마다', p), '', null, len((s.a + s.b) / 2), len(s.lo), len(s.b - s.a), len(s.hi - s.lo), ...none(9), u(STUD_WORDS[s.kind])])),
      ...parts.flatMap((p) => (p.blocks?.lintels ?? []).map((l): Row => [...lead('인방마다', p), '', null, len(l[0]), len(l[1]), len(l[2] - l[0]), len(l[3] - l[1]), ...none(9), ''])),
    ];
  }
}
/** 그림의 속을 그리는 법(벽의 왼쪽 아래에서 m) */
interface Put {
  thin: (l: readonly number[], closed?: boolean) => void;
  bold: (l: readonly number[]) => void;
  text: (text: string, x: number, y: number, turn?: number) => void;
}
/** 고리 안인지(홀짝) */
function oddAt(p: readonly number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1]! > y !== p[j + 1]! > y && x < ((p[j]! - p[i]!) * (y - p[i + 1]!)) / (p[j + 1]! - p[i + 1]!) + p[i]!) inside = !inside;
  return inside;
}
