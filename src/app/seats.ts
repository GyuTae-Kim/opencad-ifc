/**
 * 맞춘 자리를 기억한다(51차 — overlay.ts). 살핀 짝(clashseen.ts)처럼 이 브라우저의 localStorage에만 두고 파일에는 적지 않는다: 같은 두 파일을 다시 겹칠 때 파일을 더 고르지 않아도 된다.
 *
 * - 어느 파일인지는 두 IfcProject의 GlobalId로 안다. 다르거나 없으면 아는 자리가 없는 것이다
 * - 바로 되살리는 것은 두 파일의 이름, 좌표의 기준(지도 변환·지도 좌표계·진북), 형상이 놓인 범위까지 모두 그때와 같을 때뿐이다. 하나라도 다르면 무엇이 다른지 적어 묻는다:
 *   한 템플릿에서 나온 파일들은 프로젝트의 GlobalId가 같고, 기준점을 바꾸어 다시 내보내면 같은 이름이라도 옮길 거리가 달라진다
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
  /** 형상이 놓인 범위(모형 좌표 m). 형상이 없으면 빈 줄 */
  box: number[];
}
export interface Kept {
  first: Side;
  own: Side;
  pose: Pose;
  /** 첫 모형의 모형 좌표 = R(겹친 파일의 모형 좌표) + at */
  at: P3;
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

/** 그때와 다른 것(한국어 원문) */
function odds(was: Kept, first: Side, own: Side): string[] {
  const out: string[] = [];
  if (was.first.name !== first.name) out.push(`첫 모형의 이름(앞에는 ${was.first.name})`);
  if (was.own.name !== own.name) out.push(`겹친 파일의 이름(앞에는 ${was.own.name})`);
  if (was.first.crs !== first.crs || !based(was.first.basis, first.basis)) out.push('첫 모형의 지도 좌표 변환이나 진북');
  if (was.own.crs !== own.crs || !based(was.own.basis, own.basis)) out.push('겹친 파일의 지도 좌표 변환이나 진북');
  if (!alike(was.first.box, first.box)) out.push('첫 모형이 놓인 범위');
  if (!alike(was.own.box, own.box)) out.push('겹친 파일이 놓인 범위');
  return out;
}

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

const nums = (x: unknown, n?: number): boolean => Array.isArray(x) && x.every(Number.isFinite) && (n === undefined || x.length === n);
const sided = (x: Partial<Side> | undefined): boolean => [x?.project, x?.name, x?.crs].every((v) => typeof v === 'string') && nums(x!.basis) && nums(x!.box);
const sound = (x: Partial<Kept> | null): x is Kept => sided(x?.first) && sided(x?.own) && nums(x?.at, 3) && nums(x?.pose?.move, 3) && Number.isFinite(x?.pose?.turn) && typeof x?.pose?.origin === 'boolean';
const same = (x: Kept, first: Side, own: Side): boolean => x.first.project === first.project && x.own.project === own.project;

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

  get empty(): boolean {
    this.fresh();
    return !this.list.length;
  }

  /** 두 프로젝트를 앞에 맞춘 자리와 그때와 다른 것. 여럿이면 다른 것이 가장 적은 것, 그다음 새것 */
  find(first: Side, own: Side): { kept: Kept; odd: string[] } | null {
    this.fresh();
    if (!first.project || !own.project) return null;
    const all = this.list.filter((x) => same(x, first, own)).map((kept) => ({ kept, odd: odds(kept, first, own) }));
    return all.sort((a, b) => a.odd.length - b.odd.length)[0] ?? null;
  }

  /** 두 파일(프로젝트와 이름)의 자리를 적거나(kept) 지운다(null). 저장하지 못했으면 false(이 창에서는 남는다) */
  set(first: Side, own: Side, kept: Kept | null): boolean {
    this.fresh();
    this.list = this.list.filter((x) => !(same(x, first, own) && x.first.name === first.name && x.own.name === own.name));
    if (kept) this.list = [kept, ...this.list].slice(0, MOST);
    return this.write();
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
