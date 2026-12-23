/**
 * 맞춘 자리를 기억한다(51차 — overlay.ts). 살핀 짝(clashseen.ts)처럼 이 브라우저의 localStorage에만 두고 파일에는 적지 않는다: 같은 두 파일을 다시 겹칠 때 파일을 더 고르지 않아도 된다.
 *
 * - 어느 파일인지는 두 IfcProject의 GlobalId로 안다. 다르거나 없으면 아는 자리가 없는 것이다
 * - 바로 되살리는 것은 두 파일의 이름, 좌표의 기준(지도 변환·지도 좌표계·진북), 형상이 놓인 범위까지 모두 그때와 같을 때뿐이다. 하나라도 다르면 무엇이 다른지 적어 묻는다:
 *   한 템플릿에서 나온 파일들은 프로젝트의 GlobalId가 같고, 기준점을 바꾸어 다시 내보내면 같은 이름이라도 옮길 거리가 달라진다
 * - 자리는 두 파일 사이의 것이라 겹친 차례를 가리지 않는다(52차). 거꾸로 겹치면 같은 이동을 뒤집어 놓는다: 첫 모형 = R(겹친 파일) + at 이면 겹친 파일 = R⁻¹(첫 모형 − at)이다
 * - 셋 넘게 겹쳐도 기준은 늘 첫 모형이고 파일마다 첫 모형과의 자리만 적는다. 첫 모형이 바뀌어 그 파일과 바로 맞춘 적이 없고 둘을 같은 파일에 맞춘 적이 있으면, 그것을 거친 자리를 저절로 놓지 않고 묻는다
 * - 다른 기기로는 작은 JSON 파일로 옮긴다(54차 — packSeats). 불러온 자리도 같은 조건으로 견주고, 이 브라우저에 있는 자리는 바꾸지 않는다
 * - 도는 중심이 파일의 가운데이면 형상이 바뀔 때 중심도 바뀐다. 모형 좌표끼리의 이동(at)을 함께 두어, 물은 뒤 옮길 때 그때와 같은 자리에 놓는다
 */
import type { ModelIndexData } from '../contracts';
import { frameOf, type Frame, type P3, type Pose, type Seat } from './align';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.seats';
/** 두는 수. 넘으면 오래된 것부터 버린다 */
const MOST = 200;
/** 놓인 범위와 지도 변환의 더하는 값이 이만큼(m) 안이면 같다 */
const SAME = 1e-3;
const GUID = /^[0-3][\w$]{21}$/;

/** 두 파일 가운데 하나 */
export interface Side {
  project: string;
  name: string;
  crs: string;
  /** 진북(도), 지도 변환이 있으면 이어서 지도 단위(m)와 행마다 모형 좌표의 계수 셋·더하는 값 */
  basis: number[];
  /** 형상이 놓인 범위(모형 좌표 m). 형상이 없으면 빈 줄. 첫 모형이면 모든 형상, 겹친 파일이면 실과 처음부터 감추는 것을 뺀 것이다 */
  box: number[];
}
export interface Kept {
  first: Side;
  own: Side;
  pose: Pose;
  /** 첫 모형의 모형 좌표 = R(겹친 파일의 모형 좌표) + at */
  at: P3;
}

export interface Found {
  kept: Kept;
  odd: string[];
  turned: boolean;
}

/** 그 모형의 IfcProject GlobalId. 없거나 읽을 수 없으면 빈 글 */
export async function projectOf(index: Pick<ModelIndexData, 'tree'>, guids: (ids: Uint32Array) => Promise<string[]>): Promise<string> {
  const root = index.tree.ids[0];
  const [g] = root ? await guids(Uint32Array.of(root)).catch(() => ['']) : [''];
  return g && GUID.test(g) ? g : '';
}

/** box는 장면 좌표(m)의 전체 범위 */
export function sideOf(index: Pick<ModelIndexData, 'shift' | 'map' | 'north'>, box: ArrayLike<number> | null, project: string, name: string): Side {
  const { shift, map, north } = index;
  // 뺀 원점은 형상의 범위에 따라 달라지므로 모형 좌표의 식으로 고쳐 견준다
  const rows = map?.rows.flatMap(([x, y, z, k]) => [x, y, z, k - x * shift[0] - y * shift[1] - z * shift[2]]) ?? [];
  return { project, name, crs: map?.crs ?? '', basis: [north ?? 0, ...(map ? [map.toMetre, ...rows] : [])], box: box ? Array.from(box, (v, k) => v + shift[k % 3]!) : [] };
}

const alike = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((v, k) => Math.abs(v - b[k]!) <= SAME);
/** 계수는 더하는 값보다 촘촘히 견준다: 1 km 밖에서 1 mm가 되는 만큼 */
const based = (a: readonly number[], b: readonly number[]): boolean => alike(a, b) && a.every((v, k) => (k > 1 && (k - 2) % 4 === 3) || Math.abs(v - b[k]!) <= 1e-6);

const sited = (a: Side, b: Side): boolean => a.crs === b.crs && based(a.basis, b.basis);
/** 그때와 다른 것(한국어 원문) */
function odds(was: Kept, first: Side, own: Side): string[] {
  const out: string[] = [];
  if (was.first.name !== first.name) out.push(`첫 모형의 이름(앞에는 ${was.first.name})`);
  if (was.own.name !== own.name) out.push(`겹친 파일의 이름(앞에는 ${was.own.name})`);
  if (!sited(was.first, first)) out.push('첫 모형의 지도 좌표 변환이나 진북');
  if (!sited(was.own, own)) out.push('겹친 파일의 지도 좌표 변환이나 진북');
  if (!alike(was.first.box, first.box)) out.push('첫 모형이 놓인 범위');
  if (!alike(was.own.box, own.box)) out.push('겹친 파일이 놓인 범위');
  return out;
}
/** 그때와 모두 같은 파일인지 */
const equal = (a: Side, b: Side): boolean => a.project === b.project && a.name === b.name && sited(a, b) && alike(a.box, b.box);

const turning = (turn: number): Frame => frameOf({ move: [0, 0, 0], turn, origin: false }, { d: [0, 0, 0], mid: [0, 0, 0], zero: [0, 0, 0] });
const spun = ({ c, s }: Frame, p: P3): P3 => [c * p[0] - s * p[1], s * p[0] + c * p[1], p[2]];
/** 장면 좌표끼리의 자리 → 모형 좌표끼리의 이동. a·b는 첫 모형과 겹친 파일의 뺀 원점 */
export function between(f: Frame, a: P3, b: P3): P3 {
  const r = spun(f, b);
  return [0, 1, 2].map((k) => f.at[k]! - r[k]! + a[k]!) as P3;
}
/** 둔 것과 같은 자리에 놓는 자세. 도는 중심이 그대로면 적은 값 그대로다 */
export function poseAt({ pose, at }: Kept, seat: Seat, a: P3, b: P3): Pose {
  const f = frameOf({ ...pose, move: [0, 0, 0] }, seat);
  const now = between(f, a, b);
  const move = at.map((v, k) => v - now[k]!) as P3;
  return { ...pose, move: move.every((v, k) => Math.abs(v - pose.move[k]!) < 1e-6) ? pose.move : move };
}

/** 두 파일을 거꾸로 겹쳤을 때의 같은 자리. 옮긴 값은 도는 중심에 따라 달라 poseAt가 셈한다 */
export function flip({ first, own, pose, at }: Kept): Kept {
  const turn = -pose.turn || 0;
  return { first: own, own: first, pose: { move: [0, 0, 0], turn, origin: pose.origin }, at: spun(turning(turn), at).map((v) => -v || 0) as P3 };
}
/** 겹친 파일(q.own)을 가운데 파일에 맞춘 뒤 그 파일을 첫 모형(p.first)에 맞춘 자리 */
function through(p: Kept, q: Kept): Kept {
  const turn = (p.pose.turn + q.pose.turn) % 360 || 0;
  return { first: p.first, own: q.own, pose: { move: [0, 0, 0], turn, origin: false }, at: spun(turning(p.pose.turn), q.at).map((v, k) => v + p.at[k]!) as P3 };
}

const nums = (x: unknown, n?: number): boolean => Array.isArray(x) && x.every(Number.isFinite) && (n === undefined || x.length === n);
const sided = (x: Partial<Side> | undefined): boolean => [x?.project, x?.name, x?.crs].every((v) => typeof v === 'string') && nums(x!.basis) && nums(x!.box);
const sound = (x: Partial<Kept> | null): x is Kept => sided(x?.first) && sided(x?.own) && nums(x?.at, 3) && nums(x?.pose?.move, 3) && Number.isFinite(x?.pose?.turn) && typeof x?.pose?.origin === 'boolean';
const same = (x: Kept, first: Side, own: Side): boolean => x.first.project === first.project && x.own.project === own.project;
/** 두 파일(프로젝트와 이름)의 자리인지(겹친 차례대로) */
const mine = (x: Kept, first: Side, own: Side): boolean => same(x, first, own) && x.first.name === first.name && x.own.name === own.name;

/**
 * 두 프로젝트를 맞춘 자리와 그때와 다른 것. 여럿이면 다른 것이 가장 적은 것, 그다음 앞의 것(새것)이다. turned는 그때와 거꾸로 겹쳤는지.
 * swap은 두 파일의 범위를 서로 바꾼 자리의 셈으로 잰 것이다(Side.box): 거꾸로 겹친 때의 것과는 그것으로 견준다
 */
export function seek(list: readonly Kept[], first: Side, own: Side, swap: readonly [Side, Side] = [first, own]): Found | null {
  if (!first.project || !own.project) return null;
  const both = list.flatMap((kept) => [{ kept, turned: false, a: first, b: own }, { kept: flip(kept), turned: true, a: swap[0], b: swap[1] }]);
  const all = both.filter(({ kept }) => same(kept, first, own)).map(({ kept, turned, a, b }) => ({ kept, turned, odd: odds(kept, a, b) }));
  if (all.length) return all.sort((x, y) => x.odd.length - y.odd.length)[0]!;
  // 바로 맞춘 적이 없으면, 두 파일을 저마다 같은 파일에 맞춘 것
  const ends = both.filter(({ kept, b }) => equal(kept.own, b));
  for (const p of ends.length ? both.filter(({ kept, a }) => equal(kept.first, a)) : []) {
    const q = ends.find(({ kept }) => equal(kept.first, p.kept.own));
    if (!q) continue;
    const kept = through(p.kept, q.kept);
    // 둘을 똑같이 옮겼으면 파일에 적힌 자리가 그 자리다
    return kept.pose.turn || kept.at.some((v) => Math.abs(v) > 1e-6) ? { kept, turned: false, odd: [`첫 모형(앞에는 두 파일을 ${p.kept.own.name}에 맞춤)`] } : null;
  }
  return null;
}

/** 다른 기기로 옮기는 파일(54차)의 표시. 두 파일의 이름·프로젝트의 GlobalId·좌표의 기준·놓인 범위와 자리만 담는다 */
const MARK = 'opencad-ifc.seats';
export const packSeats = (list: readonly Kept[]): string => JSON.stringify({ format: MARK, version: 1, seats: list }, null, 1);
/** 그 파일의 자리들. 자리 파일이 아니거나 읽을 수 있는 자리가 없으면 null */
export function unpackSeats(text: string): Kept[] | null {
  try {
    const x = JSON.parse(text) as { format?: unknown; seats?: unknown };
    if (x?.format !== MARK || !Array.isArray(x.seats)) return null;
    const side = ({ project, name, crs, basis, box }: Side): Side => ({ project, name, crs, basis, box });
    const list = x.seats.filter(sound).map(({ first, own, pose: { move, turn, origin }, at }) => ({ first: side(first), own: side(own), pose: { move, turn, origin }, at }));
    return list.length ? list : null;
  } catch {
    return null;
  }
}

export class Seats {
  private list: Kept[];
  /** 마지막 저장이 됐는가 */
  private saved = true;

  constructor() {
    this.list = this.read();
  }

  /** 저장된 것. 깨졌거나 읽을 수 없으면 빈 것 */
  private read(): Kept[] {
    try {
      const x: unknown = JSON.parse(safeLocalStorage()?.getItem(KEY) ?? '[]');
      return Array.isArray(x) ? x.filter(sound) : [];
    } catch {
      return [];
    }
  }

  /** 마지막에 적은 것이 저장됐는지 */
  get kept(): boolean {
    return this.saved;
  }

  get empty(): boolean {
    this.fresh();
    return !this.list.length;
  }

  /** 앞에 맞춘 자리(seek) */
  find(first: Side, own: Side, swap?: readonly [Side, Side]): Found | null {
    this.fresh();
    return seek(this.list, first, own, swap);
  }

  /** 두 파일(프로젝트와 이름)의 자리를 적거나(kept) 지운다(null). 거꾸로 겹쳐 적은 것도 같은 자리라 바꾼다. 저장하지 못했으면 false(이 창에서는 남는다) */
  set(first: Side, own: Side, kept: Kept | null): boolean {
    this.fresh();
    this.list = this.list.filter((x) => !mine(x, first, own) && !mine(x, own, first));
    if (kept) this.list = [kept, ...this.list].slice(0, MOST);
    return this.write();
  }

  /** 파일에서 불러온 자리 가운데 여기 없는 것만 더한다. 있는 것은 바꾸지 않는다. 더한 수를 준다 */
  add(list: readonly Kept[]): number {
    this.fresh();
    const fresh = list.filter((x) => !this.list.some((y) => mine(y, x.first, x.own) || mine(y, x.own, x.first)));
    if (fresh.length) {
      this.list = [...fresh, ...this.list].slice(0, MOST);
      this.write();
    }
    return fresh.length;
  }

  /** 다른 탭이 그사이 적은 것을 덮지 않게 다시 읽는다. 저장하지 못해 이 창에만 있는 것도 남긴다 */
  private fresh(): void {
    if (this.saved) this.list = this.read();
  }

  private write(): boolean {
    try {
      const store = safeLocalStorage();
      store?.setItem(KEY, JSON.stringify(this.list));
      this.saved = !!store;
    } catch {
      this.saved = false;
    }
    return this.saved;
  }
}
