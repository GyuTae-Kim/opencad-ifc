/**
 * 현장 점검(103차)의 표시와 점검의 틀(순수 — DOM 없음): 부재마다의 결과 · 항목 · 잰 값 · 메모 · 사진, 되돌리기, 두 기기의 표시를 합치기. 부재와 잇는 것은 inspectjobs.ts, 기억하는 곳은 inspectstore.ts, 주고받는 파일은 inspectfile.ts, 누르는 막대는 inspectbar.ts.
 *
 * - 앱은 무엇을 봐야 하는지와 얼마여야 하는지를 정하지 않는다. 항목은 사용자가 넣고, 잰 값은 적은 글 그대로 둔다. 항목은 결과와 함께 이름으로 적어, 틀을 고쳐도 앞에 적은 것이 남는다
 * - 항목 하나라도 고칠 것이면 그 부재는 고칠 것이다
 * - 쓸 때마다 표시에 새 이름(id)을 붙이고 그 앞의 이름들(was)을 이어 적는다. 두 기기의 것을 합칠 때 한쪽의 이름이 다른 쪽의 was에 있으면 이어 쓴 것이라 묻지 않고, 서로 없으면 따로 쓴 것이라 묻는다. 시각으로 가르지 않는다: 기기의 시계는 어긋날 수 있다
 * - 되돌리기도 새로 쓰는 것이다: 비운 것이 합치면서 되살아나지 않게 빈 표시를 남긴다
 */
import type { PartKind } from './planbook';
import { KINDS } from './planbook';
import { safeLocalStorage } from './theme';

export type Verdict = 'ok' | 'fix';
/** 항목 하나의 결과와 잰 값(적은 글 그대로) */
export interface Answer {
  ask: string;
  verdict?: Verdict | undefined;
  got?: string;
}
/** 적을 때 부재가 어떤 꼴이었는지: 모형 좌표의 상자(m), 겉넓이와 부피, 형식과 재료 */
export interface Sig {
  box: number[];
  area: number;
  volume: number;
  type: string;
  stuff: string;
}
/** 부재를 부르는 말. 다음 판에 없어져도 무엇이었는지 알 수 있게 함께 적는다 */
export interface Face {
  mark: string;
  name: string;
  kind: PartKind;
  floor: string;
}
export interface Said {
  verdict?: Verdict;
  answers: Answer[];
  memo?: string;
  /** 사진의 이름들 */
  photos: string[];
}
/** 고칠 칸. undefined면 비운다 */
export type Edits = { [K in keyof Said]?: Said[K] | undefined };
export interface Mark extends Said {
  /** 부재의 열쇠(inspectjobs.ts) */
  key: string;
  id: string;
  /** 이 표시가 이어 쓴 앞의 이름들 */
  was: string[];
  /** 적은 때: 기기의 날과 시각 그대로(yyyy-mm-ddThh:mm) */
  at: string;
  by?: string;
  sig?: Sig;
  face: Face;
}

const blankAnswer = (a: Answer): boolean => !a.verdict && !a.got;
export const verdictOf = (s: Said | undefined): Verdict | undefined => (s?.answers.some((a) => a.verdict === 'fix') ? 'fix' : s?.verdict);
/** 아무것도 적지 않은 것(비운 것) */
export const isBare = (s: Said): boolean => !s.verdict && !s.memo && !s.photos.length && s.answers.every(blankAnswer);
/** 적은 것이 같은지 견줄 글. 항목과 사진의 차례는 보지 않는다 */
const contentOf = (s: Said): string => JSON.stringify([s.verdict ?? '', s.answers.filter((a) => !blankAnswer(a)).map((a) => [a.ask, a.verdict ?? '', a.got ?? '']).sort(), s.memo ?? '', [...s.photos].sort()]);

/** 기기의 날과 시각 */
export function stampNow(d: Date): string {
  const two = (v: number): string => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}
export function newName(): string {
  const b = new Uint8Array(9);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(36).padStart(2, '0')).join('');
}

/** 한 프로젝트의 표시들. 쓰는 것과 되돌리는 것을 여기서만 한다 */
export class Marks {
  readonly of = new Map<string, Mark>();
  /** 이 화면에서 한 걸음마다 쓴 것들(합치기는 여럿이 한 걸음): 그 앞의 표시와 쓴 표시의 이름 */
  private readonly past: { key: string; before: Mark | undefined; id: string }[][] = [];
  constructor(list: readonly Mark[] = []) {
    for (const m of list) this.of.set(m.key, m);
  }
  get undoable(): number {
    return this.past.length;
  }
  /** 적는다. 앞의 것과 같으면 그대로 두고 null */
  write(key: string, to: Edits, how: { face: Face; sig?: Sig; by?: string; at: string }): Mark | null {
    const old = this.of.get(key);
    const said: Said = { answers: old?.answers ?? [], photos: old?.photos ?? [], ...(old?.verdict ? { verdict: old.verdict } : {}), ...(old?.memo ? { memo: old.memo } : {}) };
    const next = tidy({ ...said, ...to } as Said);
    if (contentOf(next) === contentOf(said)) return null;
    // 결과를 적을 때만 그때의 꼴을 새로 적는다: 바뀐 부재의 앞 합격에 메모만 더해도 합격이 새것이 되지 않는다
    const seen = 'verdict' in to || 'answers' in to || !old?.sig;
    const mark: Mark = { key, id: newName(), was: old ? [...old.was, old.id] : [], ...next, at: how.at, ...(how.by ? { by: how.by } : {}), ...((sig) => (sig ? { sig } : {}))(seen ? how.sig : old.sig), face: how.face };
    this.take([mark]);
    return mark;
  }
  /** 바뀐 부재를 다시 보고 앞의 결과가 그대로라고 한다: 적은 것은 같아도 그때의 꼴이 새것이 된다 */
  confirm(key: string, how: { face: Face; sig?: Sig; by?: string; at: string }): Mark | null {
    const old = this.of.get(key);
    if (!old) return null;
    const { by: _, sig: __, ...rest } = old;
    const mark: Mark = { ...rest, id: newName(), was: [...old.was, old.id], at: how.at, ...(how.by ? { by: how.by } : {}), ...(how.sig ? { sig: how.sig } : {}), face: how.face };
    this.take([mark]);
    return mark;
  }
  /** 마지막 걸음을 되돌린다. 새로 적을 표시들을 준다(되돌릴 것이 없으면 빈 것) */
  undo(at: string): Mark[] {
    for (let step = this.past.pop(); step; step = this.past.pop()) {
      const back = step.flatMap(({ key, before, id }): Mark[] => {
        const now = this.of.get(key);
        if (now?.id !== id) return [];
        const mark: Mark = { ...(before ?? { key, answers: [], photos: [], at, face: now.face }), id: newName(), was: [...now.was, now.id] };
        this.follow(mark);
        this.of.set(key, mark);
        return [mark];
      });
      if (back.length) return back;
    }
    return [];
  }
  /** 앞의 걸음이 이 표시를 가리키게 한다: 이어서 되돌릴 수 있게 */
  private follow({ key, id }: Mark): void {
    const last = this.past.flat().filter((p) => p.key === key).at(-1);
    if (last) last.id = id;
  }
  /** 한 걸음으로 넣는다(쓴 것 하나나 합친 것들). 적은 것이 그대로이고 내력만 이어진 것은 되돌릴 걸음이 아니다 */
  take(list: readonly Mark[]): void {
    const step = list.flatMap((m) => {
      const before = this.of.get(m.key);
      if (before && contentOf(before) === contentOf(m) && JSON.stringify(before.sig) === JSON.stringify(m.sig)) return this.follow(m), [];
      return [{ key: m.key, before, id: m.id }];
    });
    if (step.length) this.past.push(step);
    for (const m of list) this.of.set(m.key, m);
  }
}
function tidy(s: Said): Said {
  const answers = s.answers.filter((a) => a.ask && !blankAnswer(a)).map(({ ask, verdict, got }): Answer => ({ ask, ...(verdict ? { verdict } : {}), ...(got ? { got } : {}) }));
  const memo = s.memo?.trim();
  return { answers, photos: [...new Set(s.photos)], ...(s.verdict ? { verdict: s.verdict } : {}), ...(memo ? { memo } : {}) };
}

/** 같은 부재에 두 기기가 따로 적은 것 */
export interface Clash {
  key: string;
  mine: Mark;
  theirs: Mark;
}
const chain = (...l: readonly Mark[]): string[] => [...new Set(l.flatMap((m) => [...m.was, m.id]))];
/** 이름을 뺀 앞의 이름들 */
const after = (m: Mark, ...l: readonly Mark[]): Mark => ({ ...m, was: chain(...l).filter((x) => x !== m.id) });
/** 받은 표시를 지금 것에 맞춘다: 새로 넣을 것 · 물을 것 · 그대로인 것의 수. 어느 쪽에서 합쳐도 넣고 묻는 것이 같다. 일의 양: 표시의 수 × 이어 쓴 횟수 */
export function merge(mine: ReadonlyMap<string, Mark>, theirs: readonly Mark[]): { take: Mark[]; clashes: Clash[]; same: number } {
  const take: Mark[] = [];
  const clashes: Clash[] = [];
  let same = 0;
  for (const b of theirs) {
    const a = mine.get(b.key);
    if (!a) {
      if (isBare(b)) same++;
      else take.push(b);
      continue;
    }
    if (a.id === b.id) {
      // 같은 것인데 한쪽이 더 긴 내력을 알면 그것을 넣어 둔다
      const all = after(a, a, b);
      if (all.was.length > a.was.length) take.push(all);
      same++;
    } else if (b.was.includes(a.id)) take.push(after(b, a, b));
    else if (a.was.includes(b.id)) same++;
    else if (contentOf(a) === contentOf(b)) {
      // 둘이 똑같이 적었다: 나중에 적은 것(같으면 이름의 차례)으로 두 기기가 같은 것을 고른다
      const one = a.at > b.at || (a.at === b.at && a.id > b.id) ? a : b;
      take.push(after(one, a, b));
      same++;
    } else if (isBare(a)) take.push(after(b, a, b));
    else if (isBare(b)) {
      take.push(after(a, a, b));
      same++;
    } else clashes.push({ key: b.key, mine: a, theirs: b });
  }
  return { take, clashes, same };
}
export const WAYS = ['mine', 'theirs', 'both'] as const;
export type Way = (typeof WAYS)[number];
/** 따로 적은 둘에서 고른 것. 함께(both)면 고칠 것이 앞서고 메모와 사진과 항목을 모두 남긴다 */
export function settle({ mine: a, theirs: b }: Clash, way: Way): Mark {
  const was = chain(a, b);
  if (way !== 'both') return { ...(way === 'mine' ? a : b), id: newName(), was };
  const [first, last] = a.at <= b.at ? [a, b] : [b, a];
  const answers = new Map<string, Answer>();
  for (const x of [...first.answers, ...last.answers]) {
    const old = answers.get(x.ask);
    const got = [...new Set([old?.got, x.got].filter(Boolean))].join(' / ');
    const verdict = old?.verdict === 'fix' || x.verdict === 'fix' ? 'fix' : (x.verdict ?? old?.verdict);
    answers.set(x.ask, { ask: x.ask, ...(verdict ? { verdict } : {}), ...(got ? { got } : {}) });
  }
  const verdict = [first, last].some((m) => m.verdict === 'fix') ? 'fix' : (last.verdict ?? first.verdict);
  const memo = [...new Set([first.memo, last.memo].filter(Boolean))].join('\n');
  const by = [...new Set([first.by, last.by].filter(Boolean))].join(', ');
  // 그때의 꼴은 그 결과를 적은 쪽의 것이다
  const sig = [last, first].find((m) => m.sig && verdictOf(m) === (verdict ?? verdictOf(m)))?.sig ?? last.sig ?? first.sig;
  return { key: a.key, id: newName(), was, ...tidy({ answers: [...answers.values()], photos: [...first.photos, ...last.photos], ...(verdict ? { verdict } : {}), ...(memo ? { memo } : {}) }), at: last.at, ...(by ? { by } : {}), ...(sig ? { sig } : {}), face: last.face };
}

const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
const verdict = (v: unknown): v is Verdict => v === 'ok' || v === 'fix';
/** 읽은 것에서. 꼴이 아니면 undefined */
export function markIn(x: unknown): Mark | undefined {
  const f = (x ?? {}) as Record<string, unknown>;
  const face = (f.face ?? {}) as Record<string, unknown>;
  if (!text(f.key) || !text(f.id) || typeof f.at !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(f.at)) return undefined;
  const sig = f.sig as Record<string, unknown> | undefined;
  const real = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const fine = sig && Array.isArray(sig.box) && sig.box.length === 6 && sig.box.every(real) && real(sig.area) && real(sig.volume);
  const answers = (Array.isArray(f.answers) ? f.answers : []).flatMap((a: Record<string, unknown> | null): Answer[] => (a && text(a.ask) ? [{ ask: a.ask, ...(verdict(a.verdict) ? { verdict: a.verdict } : {}), ...(text(a.got) ? { got: a.got } : {}) }] : []));
  return {
    key: f.key, id: f.id, was: (Array.isArray(f.was) ? f.was : []).filter(text), at: f.at,
    ...tidy({ answers, photos: (Array.isArray(f.photos) ? f.photos : []).filter((p): p is string => text(p) && /^[0-9a-z]+$/.test(p)), ...(verdict(f.verdict) ? { verdict: f.verdict } : {}), ...(text(f.memo) ? { memo: f.memo } : {}) }),
    ...(text(f.by) ? { by: f.by } : {}),
    ...(fine ? { sig: { box: sig.box as number[], area: sig.area as number, volume: sig.volume as number, type: String(sig.type ?? ''), stuff: String(sig.stuff ?? '') } } : {}),
    face: { mark: String(face.mark ?? ''), name: String(face.name ?? ''), kind: KINDS.includes(face.kind as PartKind) ? (face.kind as PartKind) : 'other', floor: String(face.floor ?? '') },
  };
}

// ───────────────────────── 점검의 틀 ─────────────────────────

const KEY = 'opencad-ifc.inspections';
/** 갈래마다 볼 것의 이름들 */
export interface Form {
  name: string;
  asks: Partial<Record<PartKind, string[]>>;
}
export interface Forms {
  list: Form[];
  /** 고른 틀의 이름 */
  use?: string;
}
export function formIn(x: unknown): Form | undefined {
  const f = (x ?? {}) as Record<string, unknown>;
  if (!text(f.name)) return undefined;
  const asks = (f.asks ?? {}) as Record<string, unknown>;
  return { name: f.name.trim(), asks: Object.fromEntries(KINDS.flatMap((k) => ((l) => (l.length ? [[k, l]] : []))(asksIn(Array.isArray(asks[k]) ? asks[k].filter(text).join('\n') : '')))) };
}
/** 한 줄에 하나씩 적은 항목들. 같은 것은 하나만 */
export const asksIn = (s: string): string[] => [...new Set(s.split(/\r\n|\r|\n/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean))];
export function readForms(): Forms {
  try {
    const f = JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null') as { list?: unknown; use?: unknown } | null;
    const list = (Array.isArray(f?.list) ? f.list : []).flatMap((x) => formIn(x) ?? []);
    return { list, ...(list.some((x) => x.name === f?.use) ? { use: f!.use as string } : {}) };
  } catch {
    return { list: [] };
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepForms(of: Forms): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
const MARK = 'opencad-ifc inspection forms';
export const packForms = (list: readonly Form[]): string => JSON.stringify({ format: MARK, version: 1, forms: list }, null, 1);
/** 틀 파일. 이 앱의 것이 아니면 null */
export function unpackForms(s: string): Form[] | null {
  try {
    const f = JSON.parse(s.replace(/^\u{feff}/u, '')) as { format?: unknown; forms?: unknown };
    return f?.format === MARK && Array.isArray(f.forms) ? f.forms.flatMap((x) => formIn(x) ?? []) : null;
  } catch {
    return null;
  }
}
