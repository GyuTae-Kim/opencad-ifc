/**
 * 여러 층과 단면을 PDF 한 파일로(76차, 순수 — DOM 없음): 쪽마다 도면 하나. 종이에 그리는 것은 sheet.ts, 파일의 짜임과 책갈피는 pdf.ts, 어느 도면을 어떻게 자르는지는 cutjobs.ts.
 *
 * - 축척과 용지는 모든 쪽이 같다: 「용지에 맞춤」은 가장 큰 도면이 글자와 치수까지 들어가는 가장 큰 흔한 축척이다
 * - 한 묶음(stack — 한 건물의 층들)의 도면은 종이의 같은 자리에 놓는다: 묶음의 도면들을 모두 담는 범위의 가운데가 종이의 가운데다. 넘겨 보면 벽이 겹친다.
 *   다른 건물과 단면은 저마다 가운데에 놓는다. 멀리 떨어진 두 동을 한 범위에 담으면 두 동 모두 작아진다
 * - 켜를 나눠 그리면 같은 재질은 모든 쪽에서 같은 채움이다. 재질의 이름은 그 쪽에 있는 것만 적는다
 * - 도면은 하나씩 만든다. 만든 것은 KEEP까지 들고 있다가 축척을 바꿀 때 다시 쓰고, 넘치는 것은 범위와 수만 남기고 버렸다가 쓸 때 다시 만든다. 적은 쪽은 바로 Blob으로 옮긴다: 메모리가 층의 수만큼 늘지 않는다
 * - 일은 SLICE마다 화면에 차례를 넘기고(drive), 그때 그만두었는지 본다
 * - 일의 양: 도면마다 한 번 만들고, 본 축척마다 글자를 한 번 놓는다(sheet.ts). 들고 있지 못한 도면은 새 축척을 볼 때마다 다시 만든다
 */
import type { ChangeSheet } from './changesheet';
import { Cancelled } from './client';
import type { Drawing, DrawingCounts, Dressed } from './dxf';
import type { Inker } from './glyphink';
import { PdfBook } from './pdf';
import { Type } from './pdftext';
import type { PlanCut } from './plancut';
import { fitting, others, rowsOf, Sheet, type Among, type Bounds, type Leafed, type Paper, type Placed, type SheetAsk, type SheetInfo, type Sized, type Steps } from './sheet';

/** 한 파일에 적을 도면 하나 */
export interface Leaf {
  /** 책갈피와 진행 글의 이름 */
  name: string;
  /** 도면 번호(84차 도면 묶음 — 책갈피에 이름과 함께) */
  readonly no?: string;
  /** 같은 묶음의 쪽은 도면을 종이의 같은 자리에 놓는다. 없으면 저마다 가운데 */
  stack?: number;
  /** 도면을 만든다. 그릴 것이 없으면 null. 만드는 동안 stopped가 참이면 그만둔다 */
  draw: (stopped: () => boolean) => Promise<Drawing | null>;
  /** 표제란에 적을 것 */
  info: (d: Drawing) => SheetInfo;
}
/** 그만두었는지와, 도면을 만들거나 적기 시작할 때마다 알릴 곳(n장 가운데 i번째 — 0부터) */
export interface Watch {
  stopped: () => boolean;
  tell(leaf: Pick<Leaf, 'name'>, i: number, n: number): void;
}
/** 종이에 놓은 쪽들. counts는 쪽마다의 수, middles는 묶음마다 종이의 가운데에 놓을 자리 */
export interface SetLaid extends Placed {
  leaves: readonly Leaf[];
  sized: Sized;
  counts: readonly DrawingCounts[];
  middles: ReadonlyMap<Leaf | number, readonly [number, number]>;
}

/** 이만큼(ms) 일할 때마다 화면에 차례를 넘긴다 */
const SLICE = 50;
/** 만든 도면을 들고 있는 한도(바이트의 어림) */
const KEEP = 128 * 2 ** 20;

/** 일을 끝까지. 기다릴 것이 없고 SLICE 안에 끝나면 바로 답을 준다. 그만두었으면 Cancelled를 던진다 */
export function drive<T>(steps: Steps<T>, stopped: () => boolean): T | Promise<T> {
  let from = performance.now();
  const go = (): T | Promise<T> => {
    for (;;) {
      const s = steps.next();
      if (s.done) return s.value;
      if (!s.value && performance.now() - from < SLICE) continue;
      return (s.value ?? new Promise<void>((r) => setTimeout(r))).then(() => {
        if (stopped()) throw new Cancelled();
        from = performance.now();
        return go();
      });
    }
  };
  return go();
}

/** 도면이 차지하는 메모리의 어림: 선과 해치의 수와, 벽 치수를 재며 들고 있는 칸(walldims.ts Ground — 5 cm나 긴 변의 2,000분의 1) */
function weightOf(plan: PlanCut, b: Bounds, toMetre: number): number {
  let n = 0;
  for (const list of [plan.elements, plan.beyond, plan.overhead, plan.climbs, plan.seams, plan.ceiling, plan.ceiling?.map((e) => ({ lines: e.under }))]) for (const e of list ?? []) for (const l of e.lines) n += l.points.length + 4;
  for (const e of plan.fills ?? []) for (const r of e.regions) for (const p of r) n += p.length + 4;
  const [w, h] = [(b[2] - b[0]) * toMetre, (b[3] - b[1]) * toMetre];
  const cell = Math.max(0.05, Math.max(w, h) / 2000);
  return n * 8 + ((w * h) / cell / cell) * 5;
}

/** 만들어 본 도면 하나 */
interface Seen {
  bare: Bounds;
  mats: readonly string[];
  /** 도면 아래에 적을 이름들(파일과 재질) */
  names: readonly string[];
  /** 앞 판과 달라진 데가 있는지(90차) */
  changed: boolean;
  /** 축척과 치수마다 글자까지의 범위와 수 */
  dressed: Map<string, { b: Bounds; counts: DrawingCounts }>;
  /** 들고 있는 것 */
  sheet?: Sheet;
}

export class SheetSet {
  /** 모든 쪽이 나눠 쓰는 글꼴 */
  readonly type: Type;
  private readonly seen = new Map<Leaf, Seen | null>();
  private held = 0;
  /** 들고 있지 못하는 도면 가운데 마지막에 만든 것 */
  private last?: { leaf: Leaf; sheet: Sheet };
  /** 마지막에 글자까지 들어가지 않던 도면. 다음 축척에서는 이것부터 본다(84차): 층이 많으면, 이름이 긴 단면 하나 때문에 축척마다 모든 층의 글자를 놓지 않는다 */
  private stuck?: Leaf;
  constructor(
    private readonly unit: SheetInfo['unit'],
    pen: Inker | null,
    private readonly keep = KEEP,
  ) {
    this.type = new Type(pen);
  }
  /** 브라우저가 글자를 그리지 못해 유니코드 번호로 적은 글이 있다 */
  get coded(): boolean {
    return this.type.coded;
  }

  private *sheet(leaf: Leaf, { stopped }: Watch): Steps<Sheet | null> {
    const known = this.seen.get(leaf);
    if (known === null) return null;
    if (known?.sheet) return known.sheet;
    if (this.last?.leaf === leaf) return this.last.sheet;
    const got: { d: Drawing | null } = { d: null };
    yield leaf.draw(stopped).then((d) => void (got.d = d));
    if (!got.d) return this.seen.set(leaf, null), null;
    const sheet = new Sheet(got.d, leaf.info(got.d), this.type, (yield* got.d.dressing(false)).plan);
    const seen: Seen = known ?? { bare: sheet.bare, mats: sheet.mats, names: sheet.names, changed: sheet.changed, dressed: new Map() };
    this.seen.set(leaf, seen);
    const weight = weightOf(sheet.plan, sheet.bare, this.unit.toMetre);
    if (this.held + weight <= this.keep) {
      this.held += weight;
      seen.sheet = sheet;
    } else this.last = { leaf, sheet };
    return sheet;
  }
  /** 처음 보는 도면을 만들어, 그릴 것이 있는 것만 */
  *survey(leaves: readonly Leaf[], watch: Watch): Steps<Leaf[]> {
    for (const [i, leaf] of leaves.entries()) {
      if (this.seen.has(leaf)) continue;
      watch.tell(leaf, i, leaves.length);
      yield* this.sheet(leaf, watch);
      yield;
    }
    return leaves.filter((l) => this.seen.get(l));
  }

  /** 앞 판과 달라진 도면인지(90차). survey가 준 것 */
  changed(leaf: Leaf): boolean {
    return !!this.seen.get(leaf)?.changed;
  }
  private rows(leaves: readonly Leaf[], paper: Paper): number {
    return leaves.reduce((n, l) => Math.max(n, rowsOf(this.type, this.seen.get(l)!.names, paper)), 0);
  }
  private *lay(leaves: readonly Leaf[], watch: Watch, paper: Paper, scale: number, sized: Sized): Steps<SetLaid | null | undefined> {
    const room = Sheet.area(paper, this.rows(leaves, paper));
    if (!(room.h > 0)) return null;
    const mm = Sheet.unit(this.unit.toMetre, scale);
    const stacks = new Map<Leaf | number, Bounds>();
    /** 묶음의 범위에 더하고, 넘치는지 */
    const over = (leaf: Leaf, b: Bounds): boolean => {
      const key = leaf.stack ?? leaf;
      const a = stacks.get(key) ?? b;
      const all: Bounds = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
      stacks.set(key, all);
      return Sheet.over(all, room, mm);
    };
    for (const l of leaves) if (over(l, this.seen.get(l)!.bare)) return undefined;
    const counts: DrawingCounts[] = [];
    const first = this.stuck ? leaves.indexOf(this.stuck) : -1;
    for (const i of [...(first < 0 ? [] : [first]), ...leaves.keys()]) {
      if (counts[i]) continue;
      const l = leaves[i]!;
      const { dressed, sheet } = this.seen.get(l)!;
      const key = `${scale} ${sized.sized} ${sized.inside} ${sized.tags}`;
      let got = dressed.get(key);
      if (!got) {
        if (!sheet) watch.tell(l, i, leaves.length);
        const d = yield* (yield* this.sheet(l, watch))!.dress(scale, sized.sized, sized.inside, sized.tags);
        dressed.set(key, (got = { b: d.plan.bounds!, counts: d.counts }));
        yield;
      }
      if (over(l, got.b)) {
        this.stuck = l;
        return null;
      }
      counts[i] = got.counts;
    }
    const all = [...stacks];
    return {
      paper,
      scale,
      sized,
      leaves,
      counts,
      size: [0, 1].map((i) => all.reduce((m, [, b]) => Math.max(m, (b[i + 2]! - b[i]!) * mm), 0)) as [number, number],
      middles: new Map(all.map(([key, b]) => [key, [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]])),
    };
  }
  /** 고른 대로 놓은 것(sheet.ts fitting). leaves는 survey가 준 것 */
  place(leaves: readonly Leaf[], ask: SheetAsk, watch: Watch): Steps<SetLaid | null> {
    return fitting<SetLaid>(ask, Sheet.feet(this.unit.toMetre), (...p) => this.lay(leaves, watch, ...p));
  }
  /** 종이에 놓지 않은 도면들(85차 — DXF). leaves는 survey가 준 것 */
  *loose(leaves: readonly Leaf[], sized: boolean, watch: Watch): Steps<Dressed[]> {
    const out: Dressed[] = [];
    for (const [i, l] of leaves.entries()) {
      if (!this.seen.get(l)!.sheet) watch.tell(l, i, leaves.length);
      out.push(yield* (yield* this.sheet(l, watch))!.loose(sized));
      yield;
    }
    return out;
  }
  /** 고른 축척으로 들어가지 않을 때 권할 것(sheet.ts others) */
  other(leaves: readonly Leaf[], ask: SheetAsk, watch: Watch): Steps<{ smaller: SetLaid | null; larger: SetLaid | null }> {
    return others<SetLaid>(ask, Sheet.feet(this.unit.toMetre), (...p) => this.lay(leaves, watch, ...p));
  }

  /** 쪽마다 하나씩 적는다. past(96차)면 구름의 번호를 매기고 바뀐 곳의 목록을 끝에 붙인다. 한 장이면 책갈피와 쪽 번호가 없고, 뷰어의 제목에 도면의 이름까지 */
  *pdf(laid: SetLaid, file: string, watch: Watch, past?: { firsts: readonly number[]; list: ChangeSheet | null; info: Omit<SheetInfo, 'title'> }): Steps<Blob> {
    const book = new PdfBook();
    const own = laid.leaves.length;
    const total = own + (past?.list?.pages.length ?? 0);
    const many = total > 1;
    let title = file;
    yield* this.walk(laid, watch, { before: 0, total, ...(past ? { firsts: past.firsts } : {}) }, (sheet, at, among, l) => {
      book.add(sheet.page(at, many ? among : undefined), l.name);
      if (!many) title = sheet.name;
    });
    if (past?.list) {
      const got: { m?: typeof import('./joinerydlg') } = {};
      yield import('./joinerydlg').then((m) => void (got.m = m));
      yield* got.m!.listPages(book, past.list, this.type, laid.paper, past.info, own, total);
    }
    return book.file(title, this.type.fonts);
  }
  /** 도면들의 재질의 이름. leaves는 survey가 준 것 */
  mats(leaves: readonly Leaf[]): string[] {
    return [...new Set(leaves.flatMap((l) => this.seen.get(l)!.mats))].sort();
  }
  /** 모든 쪽이 나눠 쓰는 것: 채움의 차례와 재질 줄의 수 */
  shared({ leaves, paper }: Pick<SetLaid, 'leaves' | 'paper'>): Pick<Among, 'tones' | 'rows'> {
    return { tones: this.mats(leaves), rows: this.rows(leaves, paper) };
  }
  /** 쪽마다 하나씩 만들어 put에 준다. before와 total은 앞에 놓인 쪽의 수와 모든 쪽의 수(84차 도면 묶음), firsts는 도면마다 구름의 첫 번호(90차), one은 도면 하나만 before의 바로 뒤 쪽으로 만들 때(95차 — 표와 차례를 섞은 묶음)의 그 차례와 나눠 쓰는 것 */
  *walk(laid: SetLaid, watch: Watch, { before, total, firsts, one }: { before: number; total: number; firsts?: readonly number[]; one?: { i: number; shared: Pick<Among, 'tones' | 'rows'> } }, put: (sheet: Sheet, at: Leafed, among: Among, leaf: Leaf) => void): Steps<void> {
    const { leaves, paper, scale, sized, middles } = laid;
    const { tones, rows } = one?.shared ?? this.shared(laid);
    for (const [i, l] of one ? ([[one.i, leaves[one.i]!]] as const) : leaves.entries()) {
      watch.tell(l, i, leaves.length);
      const sheet = (yield* this.sheet(l, watch))!;
      const { plan } = yield* sheet.dress(scale, sized.sized, sized.inside, sized.tags);
      plan.clouds?.forEach((c, j) => (c.text.text = String((firsts?.[i] ?? 1) + j)));
      put(sheet, { paper, scale, plan }, { tones, rows, middle: middles.get(l.stack ?? l)!, leaf: [before + (one ? 0 : i) + 1, total] }, l);
      yield;
    }
  }
}
