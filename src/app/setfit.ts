/**
 * 도면 묶음의 틀(setform.ts)을 지금 연 파일의 도면들과 짝짓는다(95차, 순수 — DOM 없음): 고른 것을 틀에 적고(remember), 틀에서 이 파일에 넣을 것을 고른다(fit).
 *
 * - 짐작하지 않는다: 이름이 같은 층과 축과 방만 쓰고, 이 파일에 없는 것 · 둘이라 정할 수 없는 것 · 방향이 다른 축은 넣지 않고 무엇인지 말한다. 틀에 없던 이 파일의 층도 말한다. 이름은 나눠 적은 자모 · 전각 · 빈칸의 수만 다르면 같은 것이다(nameKey)
 * - 단면의 자리는 평면과 나란하고 가장 가까운, 이름이 하나뿐인 축에서 잰 거리다. 이름이 같은 축이 여럿이어도 한 줄에 놓였으면(층마다 적은 격자) 하나로 본다. 다시 놓은 자리가 화면에 켜 둔 단면과 같으면 그것을 고른다
 * - 일의 양: 층과 축과 단면의 수의 곱
 */
import type { ModelIndexData } from '../contracts';
import { nameKey } from './areagroups';
import type { SheetPick } from './cutjobs';
import type { DxfJob, SectionPlaneLike } from './dxf';
import type { Which } from './revise';
import type { CutMemo, PlanMemo, SetForm, Tick } from './setform';
import { scaleList } from './sheet';

/** 지금 연 파일: 쪽이 될 수 있는 도면들과 격자, 새 단면을 도면으로 만드는 법 */
export interface SetDoc {
  index: Pick<ModelIndexData, 'storeys' | 'grids' | 'shift' | 'lengthUnit'>;
  project: string;
  picks: readonly SheetPick[];
  /** 피트 · 인치 파일인지(축척의 목록) */
  feet: boolean;
  /** 단면 하나를 쪽이 될 도면으로 */
  cut: (planes: readonly SectionPlaneLike[]) => SheetPick | null;
}
/** 이 파일에 넣지 못한 것 하나: 할 말(사전의 열쇠)과 이름들 */
export interface Missing {
  text: string;
  names?: readonly string[];
}
/** 같은 줄로 보는 거리(m)와, 나란하다고 보는 각의 코사인의 모자람 */
const SAME = 1e-3;
const LEVEL = 1e-9;
const KINDS: Readonly<Record<string, CutMemo['as']>> = { '단면 X': 'x', '단면 Y': 'y', '단면 Z(수평)': 'z', '고른 면에 나란한 단면': 'face', 단면: 'view' };
const PLANE = { x: 'cutx', y: 'cuty', face: 'face', view: 'view' } as const;
const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const;
const dot = (a: ArrayLike<number>, b: ArrayLike<number>, i = 0): number => a[0]! * b[i]! + a[1]! * b[i + 1]! + a[2]! * b[i + 2]!;

const storeyOf = ({ job, storey }: SheetPick): string => (job.title.storey === `#${storey}` ? '' : nameKey(job.title.storey ?? ''));
/** 평면마다 같은 이름 가운데 몇째인지 */
function plansIn(picks: readonly SheetPick[]): Map<SheetPick, PlanMemo> {
  const plans = picks.filter((p) => p.job.symbols);
  const by = new Map<string, SheetPick[]>();
  for (const p of plans) ((k) => by.get(k)?.push(p) ?? by.set(k, [p]))(storeyOf(p));
  return new Map(plans.map((p) => ((name, l) => [p, { storey: name, nth: l.indexOf(p), of: l.length, ...(name ? {} : { id: p.storey! }) }] as const)(storeyOf(p), by.get(storeyOf(p))!)));
}

/** 이름이 하나뿐인 축들: 평면의 앞쪽 n으로 잰 자리(장면 좌표). 나란하지 않으면 null, 같은 이름이 다른 자리에 있으면 뺀다 */
function linesOf({ index }: Pick<SetDoc, 'index'>, n: readonly number[]): Map<string, number | null | 'twice'> {
  const out = new Map<string, number | null | 'twice'>();
  for (const { axes } of index.grids ?? [])
    for (const { tag, points } of axes) {
      const name = nameKey(tag);
      if (!name || points.length < 6) continue;
      const at = dot(n, points);
      const flat = points.every((_, i) => i % 3 > 0 || Math.abs(dot(n, points, i) - at) <= SAME);
      const own = flat ? at : null;
      const was = out.get(name);
      if (was === undefined) out.set(name, own);
      else if (was !== own && !(typeof was === 'number' && own !== null && Math.abs(was - own) <= SAME)) out.set(name, 'twice');
    }
  return out;
}
/** 평면의 앞쪽과 자리(장면 좌표) */
const planeOf = ({ cut, title }: DxfJob): { as: CutMemo['as']; n: readonly number[]; at: number; tilted: boolean } => {
  const as = cut.axis === 2 ? 'z' : (KINDS[title.what] ?? 'view');
  return cut.axis === 2 ? { as, n: AXES.z, at: cut.z, tilted: false } : cut.frame ? { as, n: cut.frame[0]!, at: cut.z, tilted: true } : { as: cut.axis ? 'y' : 'x', n: cut.axis ? AXES.y : AXES.x, at: cut.z, tilted: false };
};
/** 단면의 자리를 이름으로. 섹션 박스로 자른 것은 null */
function memoOf(job: DxfJob, doc: Pick<SetDoc, 'index'>): CutMemo | null {
  const { cut } = job;
  if (cut.clip) return null;
  const { as, n, at, tilted } = planeOf(job);
  const base = { as, ...(tilted ? { dir: [...n] } : {}), ...(cut.side === -1 ? { flip: true as const } : {}) };
  const { storeys, shift } = doc.index;
  if (as === 'z') {
    // 바로 아래의 층에서. 같은 이름의 층이 둘이면 이름으로 적지 못한다
    const z = at + (shift[2] ?? 0);
    const named = storeys.filter((s) => nameKey(s.name) && storeys.filter((o) => nameKey(o.name) === nameKey(s.name)).length === 1 && Number.isFinite(s.elevation));
    const s = named.filter((x) => x.elevation <= z).sort((a, b) => b.elevation - a.elevation)[0] ?? named.sort((a, b) => a.elevation - b.elevation)[0];
    return s ? { ...base, storey: nameKey(s.name), off: z - s.elevation } : { ...base, off: z };
  }
  let near: [string, number] | undefined;
  for (const [name, x] of linesOf(doc, n)) if (typeof x === 'number' && (!near || Math.abs(x - at) < Math.abs(near[1] - at) - 1e-9)) near = [name, x];
  return near ? { ...base, grid: near[0], off: at - near[1] } : { ...base, off: at + dot(n, shift) };
}
/** 틀의 단면을 이 파일의 평면으로. 넣지 못하면 그 까닭 */
function planeFor(memo: CutMemo, form: SetForm, doc: SetDoc): SectionPlaneLike | Missing {
  const { as, dir, flip, grid, storey, off } = memo;
  const n = dir ?? AXES[as as 'x' | 'y' | 'z'];
  const { storeys, shift } = doc.index;
  let at: number;
  if (storey !== undefined) {
    const own = storeys.filter((s) => nameKey(s.name) === storey && Number.isFinite(s.elevation));
    if (own.length !== 1) return { text: own.length ? '같은 이름의 층이 여럿이라 놓지 못한 단면:' : '층이 없어 놓지 못한 단면:', names: [cutName(memo)] };
    at = own[0]!.elevation + off - (shift[2] ?? 0);
  } else if (grid !== undefined) {
    const line = linesOf(doc, n).get(grid);
    if (typeof line !== 'number') return { text: line === undefined ? '축이 없어 놓지 못한 단면:' : line === null ? '축의 방향이 달라 놓지 못한 단면:' : '같은 이름의 축이 여럿이라 놓지 못한 단면:', names: [cutName(memo)] };
    at = line + off;
  } else {
    if (!form.project || form.project !== doc.project) return { text: '축이나 층의 이름으로 적지 못해, 만든 파일에서만 쓸 수 있는 단면:', names: [cutName(memo)] };
    at = off - dot(n, shift);
  }
  const k = flip ? -1 : 1;
  return dir ? { normal: dir.map((v) => v * k), dir, offset: at * k, ...(flip ? { flip } : {}), id: PLANE[as as 'x'], axis: null } : { normal: n.map((v) => v * k + 0), offset: at * k, axis: as as 'x' };
}
/** 단면을 부르는 이름: 「B + 1.2 m」 */
export function cutName({ grid, storey, off, as }: CutMemo): string {
  const far = Number(Math.abs(off).toFixed(3));
  const name = grid ?? storey;
  return name === undefined ? `${as.toUpperCase()} ${Number(off.toFixed(3))} m` : far ? `${name} ${off < 0 ? '−' : '+'} ${far} m` : name;
}

/** 도면마다의 열쇠: 옮긴 차례와 고친 번호를 적는 이름. 다른 파일에서도 같은 층이면 같다 */
export function keysOf(doc: Pick<SetDoc, 'picks' | 'index'>): string[] {
  const plans = plansIn(doc.picks);
  let side = 0;
  const seen = new Map<string, number>();
  return doc.picks.map((p) => {
    const plan = plans.get(p);
    const key = plan ? `plan ${plan.id === undefined ? plan.storey : `#${plan.id}`}${plan.nth ? ` (${plan.nth + 1})` : ''}` : p.job.face ? `side ${side++}` : ((m) => `cut ${m ? `${m.as}${m.flip ? '-' : ''} ${cutName(m)}` : 'box'}`)(memoOf(p.job, doc));
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return n ? `${key} (${n + 1})` : key;
  });
}

/** 고른 것: 도면마다 켰는지, 표들, 켠 칸들, 용지, 옮긴 차례와 뺀 쪽 */
export interface SetState {
  on: readonly boolean[];
  tables: readonly Which[];
  ticks: readonly Tick[];
  sheet: NonNullable<SetForm['sheet']>;
  seq: readonly string[];
  drop: ReadonlyMap<Which, ReadonlySet<string>>;
}
/** 고른 것을 틀로. left는 틀에 적지 못한 것 */
export function remember(name: string, state: SetState, doc: SetDoc): { form: SetForm; left: Missing[] } {
  const { picks, project } = doc;
  const plans = plansIn(picks);
  const own = picks.filter((_, i) => state.on[i]);
  const mine = own.flatMap((p) => plans.get(p) ?? []);
  const faces = picks.filter((p) => p.job.face);
  const cuts = own.filter((p) => !p.job.symbols && !p.job.face).map((p) => memoOf(p.job, doc));
  const boxed = cuts.filter((c) => !c).length;
  const loose = cuts.flatMap((c) => (c && c.grid === undefined && c.storey === undefined ? [cutName(c)] : []));
  const drop = [...state.drop].flatMap(([w, l]): [Which, string[]][] => (l.size && state.tables.includes(w) ? [[w, [...l]]] : []));
  return {
    form: {
      name,
      ...(project ? { project } : {}),
      plans: plans.size && mine.length === plans.size ? 'all' : mine,
      sides: faces.flatMap((p, i) => (own.includes(p) ? [i] : [])),
      cuts: cuts.flatMap((c) => c ?? []),
      tables: [...state.tables],
      ticks: [...state.ticks],
      sheet: { ...state.sheet },
      ...(state.seq.length ? { seq: [...state.seq] } : {}),
      ...(drop.length ? { drop } : {}),
    },
    left: [
      ...(boxed ? [{ text: '섹션 박스로 자른 단면은 틀에 넣지 않았습니다. 화면에서 다시 켜야 합니다.' }] : []),
      ...(loose.length ? [{ text: '나란한 축이나 층의 이름이 없어, 이 파일에서만 다시 놓을 수 있는 단면:', names: loose }] : []),
      ...(loose.length && !project ? [{ text: '이 파일에는 프로젝트의 GlobalId가 없어 그 단면은 다시 놓지 못합니다.' }] : []),
    ],
  };
}

/** 틀에서 이 파일에 넣을 것. add는 도면의 목록에 더할 단면들(on의 끝에 이어진다), scale은 쓸 수 없으면 0(용지에 맞춤) */
export interface Fitted {
  on: boolean[];
  add: SheetPick[];
  sheet?: SetState['sheet'];
  missing: Missing[];
}
export function fit(form: SetForm, doc: SetDoc): Fitted {
  const { picks } = doc;
  const plans = plansIn(picks);
  const on = picks.map((p) => (p.job.symbols ? form.plans === 'all' : p.job.face ? false : form.cuts === 'now'));
  const missing: Missing[] = [];
  const say = (text: string, names: readonly string[]): void => void (names.length && missing.push({ text, names }));
  if (form.plans !== 'all') {
    const [gone, twice, foreign]: string[][] = [[], [], []];
    for (const memo of form.plans) {
      const alike = [...plans].filter(([, m]) => m.storey === nameKey(memo.storey));
      if (memo.id !== undefined || !memo.storey) {
        const own = form.project && form.project === doc.project ? alike.find(([, m]) => m.id === memo.id) : undefined;
        if (own) on[picks.indexOf(own[0])] = true;
        else foreign!.push(`#${memo.id}`);
      } else if (!alike.length) gone!.push(memo.storey);
      else if (alike.length !== memo.of) twice!.push(memo.storey);
      else on[picks.indexOf(alike.find(([, m]) => m.nth === memo.nth)![0])] = true;
    }
    say('이 파일에 없는 층:', gone!);
    say('같은 이름의 층의 수가 달라 정하지 못한 층:', [...new Set(twice!)]);
    say('이름이 없어 만든 파일에서만 찾을 수 있는 층:', foreign!);
    const told = new Set(form.plans.map((m) => nameKey(m.storey)));
    say('틀에 없어 넣지 않은 이 파일의 층:', [...plans].flatMap(([p, m]) => (on[picks.indexOf(p)] || (m.storey && told.has(m.storey)) ? [] : [nameKey(p.job.title.storey!) || `#${p.storey}`])));
  }
  const faces = picks.flatMap((p, i) => (p.job.face ? [i] : []));
  if (form.sides.length && !faces.length) missing.push({ text: '이 파일에는 그릴 입면도가 없습니다.' });
  for (const s of form.sides) if (faces[s] !== undefined) on[faces[s]!] = true;
  const add: SheetPick[] = [];
  if (form.cuts !== 'now') {
    const cuts = picks.flatMap((p, i) => (p.job.symbols || p.job.face || p.job.cut.clip ? [] : [{ i, plane: planeOf(p.job), flip: p.job.cut.side === -1 }]));
    for (const memo of form.cuts) {
      const plane = planeFor(memo, form, doc);
      if ('text' in plane) {
        const was = missing.find((m) => m.text === plane.text);
        if (was) was.names = [...was.names!, ...plane.names!];
        else missing.push(plane);
        continue;
      }
      const n = memo.dir ?? AXES[memo.as as 'x' | 'y' | 'z'];
      const at = plane.offset * (memo.flip ? -1 : 1);
      const same = cuts.find((c) => c.flip === !!memo.flip && 1 - dot(c.plane.n, n) < LEVEL && Math.abs(c.plane.at - at) < 1e-6);
      if (same) on[same.i] = true;
      else {
        const pick = doc.cut([plane]);
        if (pick) add.push(pick);
        else missing.push({ text: '이 파일에서 놓지 못한 단면:', names: [cutName(memo)] });
      }
    }
    const shut = cuts.filter((c) => !on[c.i]).length + picks.filter((p) => p.job.cut.clip && !p.job.symbols).length;
    if (shut) missing.push({ text: '화면에 켜 둔 단면은 이 틀에 없어 넣지 않았습니다.' });
  }
  let { sheet } = form;
  if (sheet?.scale && !scaleList(doc.feet).includes(sheet.scale)) {
    missing.push({ text: '이 파일의 단위로는 고를 수 없는 축척이라 「용지에 맞춤」으로 두었습니다:', names: [`1:${sheet.scale}`] });
    sheet = { ...sheet, scale: 0 };
  }
  return { on: [...on, ...add.map(() => true)], add, ...(sheet ? { sheet } : {}), missing };
}
