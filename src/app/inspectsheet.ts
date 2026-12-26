/**
 * 현장 점검표(103차, 순수 — DOM 없음): 층과 갈래마다 몇 개 남았는지, 부재마다의 결과와 항목과 메모, 끝났다고 한 일인데 보지 않은 부재, 이 판에 없는 부재의 표시, 사진. 잇는 것은 inspectjobs.ts, 칸은 kindcell.ts, 칸을 늘어놓는 것은 joinerysheet.ts layCells.
 *
 * - 결과는 사람이 적은 것이다. 앱은 어느 것이 합격이라고 하지 않고, 적은 뒤에 부재가 바뀌었는지만 말한다
 * - 구획으로 나눈 부재(104차)는 구획마다 한 줄이고, 온 부재에 적은 것이 있으면 그것도 한 줄이다. 결과가 두 번 넘게 바뀐 것은 「결과가 바뀐 이력」에 때마다 한 줄로 적는다
 * - 사진은 PDF에만 들어간다. DXF와 CSV에는 몇 장인지만 적는다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { fmtCount, fmtNum } from './format';
import { jpegOf } from './inspectfile';
import { type Face, homeOf, isBare, logOf, type Mark, type Said, type Turn, verdictOf } from './inspectbook';
import type { Change, InspectElement, Stand, Standing, State } from './inspectjobs';
import { faceOf, STATES } from './inspectjobs';
import type { Inspection } from './inspectwork';
import { layCells, widthFor, wrapped, type Cell, type Room } from './joinerysheet';
import { kindCell } from './kindcell';
import type { Photo } from './pdf';
import { KIND_WORDS, KINDS } from './planbook';
import { dayText, type Day } from './plandays';
import type { Paced, PlanCut } from './plancut';
import type { Lettering } from './roomtext';
import { uiText } from './screen';

export const STATE_WORDS: Readonly<Record<State, string>> = { none: '아직', again: '다시 볼 것', fix: '고칠 것', ok: '합격' };
/** 표에 넣을 부재: 적은 것만 · 고칠 것만 · 모두(현장에 들고 갈 빈 표) */
export const SHOWS = ['said', 'fix', 'all'] as const;
export type Show = (typeof SHOWS)[number];
const LAYER = 'IfcPerformanceHistory';
/** 첫 칸과 칸 이름을 꺾는 너비: 용지가 좁으면 차례로 좁힌다(현장에서는 A4에 뽑는다). 끝 칸은 남은 너비에서 적어도 LEAST, 많아야 MOST */
const FOLDS = [[24, 11], [16, 7], [11, 5]] as const;
const [LEAST, MOST] = [16, 48];
/** 사진 칸의 너비와 높이(글자 높이의 배수) */
const [WIDE, HIGH] = [34, 26];
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** 바뀐 것의 말. 옮긴 거리는 파일의 길이 단위로 */
export function changeText(l: readonly Change[], unit: Pick<ModelIndexData['lengthUnit'], 'name' | 'toMetre'>): string {
  return l.map((c) => (c.what === 'moved' ? uiText(`옮겨짐 ${fmtNum(Number((c.by / unit.toMetre).toPrecision(3)))} ${unit.name}`) : uiText({ size: '크기가 바뀜', shape: '모양이 바뀜', type: '형식이 바뀜', stuff: '재료가 바뀜' }[c.what]))).join(' · ');
}
/** 항목과 메모를 한 줄로 */
export const remarkOf = (s: Said): string => [...s.answers.map((a) => `${a.ask}: ${[a.verdict && uiText(STATE_WORDS[a.verdict]), a.got].filter(Boolean).join(' ')}`), ...(s.memo ? [s.memo.replace(/\s*\n\s*/g, ' / ')] : [])].join(' · ');
export const titleOf = (f: Face): string => [f.mark, f.name && f.name !== f.mark ? f.name : ''].filter(Boolean).join(' ');

export interface InspectAsk {
  show: Show;
  /** 끝났다고 한 일인데 보지 않은 부재(공정표와 견주었을 때만)와 그 날 */
  late?: { day: Day; list: { e: InspectElement; end: Day; tasks: string[] }[] };
}
interface Row {
  e?: InspectElement;
  face: Face;
  stand: Pick<Standing, 'state' | 'changes'>;
  mark?: Mark;
  /** 구획의 이름 */
  piece?: string;
}
/** 부재와 구획의 이름 */
const nameOf = ({ face, piece }: Pick<Row, 'face' | 'piece'>): string => [titleOf(face), piece].filter(Boolean).join(' · ');
const goneRow = (m: Mark): Row => ({ face: m.face, stand: { state: verdictOf(m) ?? 'none', changes: [] }, mark: m, ...(m.part ? { piece: m.part.name } : {}) });
/** 이력으로 적을 때들. 한 번 적은 것은 이력이 아니다 */
const turnsOf = ({ mark }: Pick<Row, 'mark'>): readonly Turn[] => ((l) => (l.length > 1 ? l : []))(logOf(mark));

const membersIn = (rows: readonly Row[]): number => new Set(rows.map((r) => r.e)).size;

export class InspectBoard {
  readonly count: Record<State, number>;
  readonly gone: Mark[];
  private readonly stand: Stand;
  private readonly pictures = new Map<string, Photo | null>();
  private rows: { floor: string; rows: Row[] }[];
  /** 층과 갈래마다의 수. 창을 연 때의 것이다: 다른 탭이 적는 동안 한 표의 수가 서로 어긋나지 않게 */
  private readonly groups: { e: InspectElement; many: number; count: Record<State, number> }[];
  constructor(private readonly own: Inspection, private readonly unit: ModelIndexData['lengthUnit'], private readonly ask: InspectAsk) {
    this.stand = own.stand;
    const { site } = own;
    this.count = this.stand.count();
    this.gone = this.stand.gone();
    const rank = new Map(site.floors.map((f, i) => [f.key, i]));
    const rowsOf = (e: InspectElement): Row[] => {
      const { own: whole, pieces } = this.stand.of(e);
      return [...(!pieces.length || whole.mark ? [{ e, face: faceOf(e), stand: whole, ...(whole.mark ? { mark: whole.mark } : {}) }] : []), ...pieces.map((p) => ({ e, face: faceOf(e), stand: p, mark: p.mark, piece: p.mark.part!.name }))].filter((r) => ask.show === 'all' || (ask.show === 'fix' ? r.stand.state === 'fix' : !!r.mark));
    };
    const rowsIn = new Map(site.elements.map((e) => [e, rowsOf(e)]));
    const list = site.elements.filter((e) => rowsIn.get(e)!.length);
    list.sort((a, b) => (rank.get(a.floor?.key ?? '') ?? Infinity) - (rank.get(b.floor?.key ?? '') ?? Infinity) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || natural.compare(a.mark, b.mark) || natural.compare(a.name, b.name) || a.id - b.id);
    const by = new Map<string, Row[]>();
    for (const e of list) ((k) => (by.get(k) ?? by.set(k, []).get(k)!).push(...rowsIn.get(e)!))(e.floor?.name ?? uiText('층 없음'));
    this.rows = [...by].map(([floor, rows]) => ({ floor, rows }));
    const groups = new Map<string, InspectElement[]>();
    const floors = [...site.floors.map((f) => f.key), ''];
    for (const e of site.elements) ((k) => (groups.get(k) ?? groups.set(k, []).get(k)!).push(e))(`${floors.indexOf(e.floor?.key ?? '')} ${KINDS.indexOf(e.kind)}`);
    this.groups = [...groups].sort(([a], [b]) => natural.compare(a, b)).map(([, l]) => ({ e: l[0]!, many: l.length, count: this.stand.count(l) }));
  }
  get empty(): boolean {
    return !this.rows.length && !this.gone.length && !this.ask.late?.list.length;
  }
  get size(): number {
    return this.rows.reduce((n, f) => n + membersIn(f.rows), 0);
  }
  /** 적은 표시들과 그 이름: 사진을 넣을 차례대로 */
  private *shots(): Generator<{ name: string; words: string[] }> {
    const all = [...this.rows.flatMap((f) => f.rows), ...(this.ask.show === 'fix' ? this.gone.filter((m) => verdictOf(m) === 'fix') : this.gone).map(goneRow)];
    for (const { face, stand, mark, piece } of all) for (const [i, name] of (mark?.photos ?? []).entries()) yield { name, words: [`${nameOf({ face, ...(piece ? { piece } : {}) })}${mark!.photos.length > 1 ? ` (${i + 1}/${mark!.photos.length})` : ''}`, [face.floor || uiText('층 없음'), uiText(STATE_WORDS[stand.state]), mark!.at.replace('T', ' ')].join(' · '), remarkOf(mark!)].filter(Boolean) };
  }
  /** 사진들을 읽어 둔다. 종이에 놓기 전에 한 번 */
  async ready(): Promise<void> {
    for (const { name } of this.shots()) {
      if (this.pictures.has(name)) continue;
      const b = await this.own.photo(name);
      this.pictures.set(name, b && jpegOf(new Uint8Array(await b.arrayBuffer())));
    }
  }
  private resultOf({ stand }: Row): string {
    const how = changeText(stand.changes, this.unit);
    return uiText(STATE_WORDS[stand.state]) + (how ? ` (${how})` : '');
  }
  notes(): string[] {
    const { count: c, own, ask, stand } = this;
    const n = fmtCount;
    const lost = [...this.pictures.values()].filter((p) => !p).length;
    return [
      uiText(`부재 ${n(own.site.elements.length)}개 가운데 합격 ${n(c.ok)}개, 고칠 것 ${n(c.fix)}개, 다시 볼 것 ${n(c.again)}개, 아직 보지 않은 것 ${n(c.none)}개입니다.`),
      ...(own.form ? [`${uiText('점검의 틀:')} ${own.form.name}`] : []),
      uiText('결과는 사람이 적은 것입니다. 「다시 볼 것」은 합격이라고 적은 뒤에 크기 · 자리 · 모양 · 형식 · 재료가 바뀐 부재입니다.'),
      ...(stand.whole ? [uiText(`모형 전체가 ${fmtNum(Number((Math.hypot(...stand.whole) / this.unit.toMetre).toPrecision(4)))} ${this.unit.name} 옮겨진 것으로 보고, 그만큼은 바뀐 것으로 치지 않았습니다.`)] : []),
      ...(ask.late ? [uiText(`공정표에서 ${dayText(ask.late.day)}까지 끝나는 일의 부재 가운데 ${n(ask.late.list.length)}개를 아직 보지 않았습니다.`)] : []),
      ...(own.site.shared ? [uiText(`GlobalId가 비었거나 겹친 부재 ${n(own.site.shared)}개는 자리로 가렸습니다. 옮겨지면 다른 부재로 봅니다.`)] : []),
      ...(lost ? [uiText(`넣지 못한 사진 ${n(lost)}장`)] : []),
    ];
  }

  private tables(): { mark: string; count: string; heads: string[]; rows: string[][] }[] {
    const u = uiText;
    const n = fmtCount;
    const { site } = this.own;
    const out: ReturnType<InspectBoard['tables']> = [];
    const { groups: list } = this;
    if (list.length) {
      const line = (name: string, kind: string, many: number, c: Record<State, number>): string[] => [name, kind, n(many), ...STATES.toReversed().map((s) => n(c[s]))];
      out.push({ mark: u('남은 것'), count: '', heads: [u('층'), u('부재의 갈래'), u('개수'), ...STATES.toReversed().map((s) => u(STATE_WORDS[s]))], rows: [...list.map(({ e, many, count }) => line(e.floor?.name ?? u('층 없음'), u(KIND_WORDS[e.kind]), many, count)), line(u('합계'), '', site.elements.length, this.count)] });
    }
    for (const { floor, rows } of this.rows)
      out.push({ mark: `${u('점검')} ${floor}`, count: u(`부재 ${n(membersIn(rows))}개`), heads: [u('부재'), u('자리'), u('결과'), u('적은 때'), u('적은 사람'), u('사진'), u('항목과 메모')], rows: rows.map((r) => [nameOf(r), (r.e && site.spot(r.e)) || '-', this.resultOf(r), r.mark?.at.replace('T', ' ') ?? '', r.mark?.by ?? '', r.mark?.photos.length ? n(r.mark.photos.length) : '', r.mark ? remarkOf(r.mark) : '']) });
    const turned = [...this.rows.flatMap((f) => f.rows), ...this.gone.map(goneRow)].filter((r) => turnsOf(r).length);
    if (turned.length) out.push({ mark: u('결과가 바뀐 이력'), count: '', heads: [u('부재'), u('층'), u('적은 때'), u('결과'), u('적은 사람'), u('그때 고칠 것')], rows: turned.flatMap((r) => turnsOf(r).map((t) => [nameOf(r), r.face.floor || u('층 없음'), t.at.replace('T', ' '), u(STATE_WORDS[t.verdict ?? 'none']), t.by ?? '', t.note ?? ''])) });
    const { late } = this.ask;
    if (late?.list.length) out.push({ mark: u('끝났다고 한 일인데 보지 않은 부재'), count: u(`부재 ${n(late.list.length)}개`), heads: [u('부재'), u('층'), u('자리'), u('끝나는 날'), u('일')], rows: late.list.map(({ e, end, tasks }) => [titleOf(faceOf(e)), e.floor?.name ?? u('층 없음'), site.spot(e) || '-', dayText(end), tasks.join(' · ')]) });
    if (this.gone.length) out.push({ mark: u('이 판에 없는 부재의 표시'), count: u(`부재 ${n(new Set(this.gone.map(homeOf)).size)}개`), heads: [u('부재'), u('층'), u('결과'), u('적은 때'), u('적은 사람'), u('항목과 메모')], rows: this.gone.map((m) => [nameOf(goneRow(m)), m.face.floor || u('층 없음'), u(STATE_WORDS[verdictOf(m) ?? 'none']), m.at.replace('T', ' '), m.by ?? '', remarkOf(m)]) });
    return out;
  }
  private get id(): ExpressId {
    return this.own.site.elements[0]?.id ?? 0;
  }
  private cells(pen: Lettering, { w: broad, h: high }: Room, photos: boolean): Cell[] {
    const { id } = this;
    const t = DIM * pen.size;
    const most = Math.max(4, Math.floor(Math.min(high, 400 * t) / t / 1.75 - 8));
    const out: Cell[] = [];
    for (const { mark, count, heads: all, rows: whole } of this.tables()) {
      // 아무도 이름을 적지 않았거나 사진이 없으면 그 칸을 두지 않는다
      const live = all.map((_, k) => !k || k === all.length - 1 || whole.some((w) => w[k]));
      const [heads, list] = [all.filter((_, k) => live[k]), whole.map((w) => w.filter((_, k) => live[k]))];
      /** 끝 칸을 뺀 칸들의 너비(글자 높이의 배수 — kindcell.ts가 칸마다 1.2를 더한다) */
      const rest = (name: number, fold: number): number => heads.slice(0, -1).reduce((s, head, k) => s + 1.2 + [...wrapped(head, fold, pen.wide), ...list.flatMap((w) => (k ? [w[k]!] : wrapped(w[0]!, name, pen.wide)))].reduce((m, x) => Math.max(m, pen.wide(x)), 0), 0);
      const room = (name: number, fold: number): number => broad / t - rest(name, fold) - 2.6;
      const [name, fold] = FOLDS.find((f) => room(f[0], f[1]) >= LEAST) ?? FOLDS.at(-1)!;
      const remark = Math.min(MOST, Math.max(LEAST, room(name, fold)));
      const rows = list.flatMap((words) => {
        const [first, last] = [wrapped(words[0]!, name, pen.wide), words.at(-1) ? wrapped(words.at(-1)!, remark, pen.wide) : ['']];
        return Array.from({ length: Math.max(first.length, last.length) }, (_, i) => [first[i] ?? '', ...words.slice(1, -1).map((w) => (i ? '' : w)), last[i] ?? '']);
      });
      for (let i = 0; i < rows.length; i += most) out.push(kindCell({ id, layer: LAYER, plate: (...at) => plaque(...at), art: null, rows: [], mark: i ? `${mark} ${uiText('(이어서)')}` : mark, count: i ? '' : count, heads, fold, lines: rows.slice(i, i + most).map((words) => ({ words })) }, pen));
    }
    if (photos) for (const { name, words } of this.shots()) ((p) => p && out.push(this.shot(p, words, pen, high)))(this.pictures.get(name));
    return out;
  }
  /** 사진 한 장의 칸: 사진과 그 밑의 글. 그림의 자리(tall)로 두면 같은 줄에 놓인 표가 그만큼 밀려 내려가므로 글의 자리로 둔다 */
  private shot(photo: Photo, words: readonly string[], pen: Lettering, high: number): Cell {
    const { id } = this;
    const t = DIM * pen.size;
    const pad = 0.6 * t;
    const w = WIDE * t;
    const rows = words.flatMap((s) => wrapped(s, WIDE - 1.2, pen.wide));
    // 메모가 아주 길어 한 장에 들지 않으면 표에 적은 것으로 갈음한다
    const room = Math.max(3, Math.floor(high / t / 1.6 - HIGH / 1.6 - 3));
    const said = rows.length > room ? [...rows.slice(0, room - 1), '…'] : rows;
    const foot = HIGH * t + said.length * 1.6 * t + 2 * pad;
    return {
      key: `photo ${words[0]}`, w, head: 0, tall: 0, drop: 0, foot, marked: false,
      put: (sheet, x, top, _base, _floor, low) => {
        const base = top - HIGH * t;
        const k = Math.min((w - 2 * pad) / photo.w, (HIGH * t - 2 * pad) / photo.h);
        const [pw, ph] = [photo.w * k, photo.h * k];
        (sheet.photos ??= []).push({ photo, box: [x + (w - pw) / 2, base + (HIGH * t - ph) / 2, pw, ph] });
        const size = (s: string): number => pen.wide(s) * t;
        sheet.signs!.push({ id, layer: LAYER, lines: [{ points: [x, low, x + w, low, x + w, top, x, top], closed: true }], texts: said.map((s, i) => ({ text: s, x: x + pad + size(s) / 2, y: base - pad / 2 - (0.8 + 1.6 * i) * t, height: t, width: size(s), left: true })) });
      },
    };
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }, false), pen);
  }
  /** photos는 종이(PDF)에 놓을 때만. DXF는 끝없는 자리다 */
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen, room, Number.isFinite(room.h)), { id: this.id, layer: LAYER, notes: this.notes() }, this.unit.toMetre, pen, room);
  }
  /** CSV: 부재마다 한 줄. 표에 넣을 것을 고른 대로 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { site } = this.own;
    const late = new Map(this.ask.late?.list.map((x) => [x.e, x]));
    const shown = new Set(this.rows.flatMap((f) => f.rows.map((r) => r.e)));
    const all = [...this.rows.flatMap((f) => f.rows), ...this.gone.map(goneRow)];
    // 나눈 부재나 결과가 바뀐 것이 없으면 그 칸을 두지 않는다
    const [split, turned] = [all.some((r) => r.piece), all.some((r) => turnsOf(r).length)];
    const line = (r: Row, key: string): (string | number | null)[] => [
      r.face.floor, u(KIND_WORDS[r.face.kind]), r.face.mark, r.face.name, ...(split ? [r.piece ?? ''] : []), r.e ? site.spot(r.e) : '', u(r.e ? STATE_WORDS[r.stand.state] : '이 판에 없음') + (r.e ? '' : ` (${u(STATE_WORDS[r.stand.state])})`), changeText(r.stand.changes, this.unit),
      r.mark?.answers.map((a) => `${a.ask}: ${[a.verdict && u(STATE_WORDS[a.verdict]), a.got].filter(Boolean).join(' ')}`).join(' · ') ?? '', r.mark?.memo ?? '', r.mark?.photos.length ?? 0, r.mark?.at.replace('T', ' ') ?? '', r.mark?.by ?? '', ...(this.ask.late ? [((x) => (x ? dayText(x.end) : ''))(r.e && late.get(r.e))] : []), ...(turned ? [turnsOf(r).map((t) => `${t.at.replace('T', ' ')} ${u(STATE_WORDS[t.verdict ?? 'none'])}${t.note ? ` (${t.note})` : ''}`).join(' → ')] : []), key.split('@')[0]!,
    ];
    return [
      [u('층'), u('부재의 갈래'), u('번호'), u('이름'), ...(split ? [u('구획')] : []), u('자리'), u('결과'), u('바뀐 것'), u('항목'), u('메모'), u('사진'), u('적은 때'), u('적은 사람'), ...(this.ask.late ? [u('보지 않고 끝난 날')] : []), ...(turned ? [u('결과가 바뀐 이력')] : []), 'GlobalId'],
      ...this.rows.flatMap((f) => f.rows.map((r) => line(r, r.e!.key))),
      ...(this.ask.late?.list ?? []).filter(({ e }) => !shown.has(e)).map(({ e }) => line({ e, face: faceOf(e), stand: this.stand.of(e) }, e.key)),
      ...this.gone.filter((m) => !isBare(m)).map((m) => line(goneRow(m), homeOf(m))),
    ];
  }
}
