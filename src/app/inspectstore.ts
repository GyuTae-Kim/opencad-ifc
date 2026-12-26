/**
 * 현장 점검의 표시와 사진을 이 브라우저의 IndexedDB(opencad-ifc-inspect)에 둔다(103차). 어디로도 보내지 않는다. 사진이 많아 localStorage에는 들지 않는다.
 *
 * - 표시와 그 사진은 한 거래로 적는다: 사진이 없는 표시나 반만 적힌 것이 남지 않는다. 저장 공간이 모자라면 거래가 통째로 물러나고 하지 못했다고 말한다
 * - 그만 쓰는 사진은 표시를 적을 때 지우지 않는다: 되돌리기가 사진까지 되살려야 한다. 점검을 처음 열 때 어느 표시에도 없는 것만 지운다(그때 적힌 표시를 같은 거래에서 다시 읽는다)
 * - 같은 모형을 다른 탭에서도 점검하면, 이 탭이 모르는 표시를 덮지 않고 돌려준다
 * - IndexedDB가 없거나 막힌 환경(비공개 창 등)에서는 메모리에만 두고, 저장되지 않는다고 말한다
 */
import type { Mark } from './inspectbook';
import { markIn } from './inspectbook';

const DB = 'opencad-ifc-inspect';

/** 한 프로젝트의 표시와 사진을 두는 곳 */
export interface Shelf {
  /** 창을 닫으면 사라지는지 */
  readonly brief: boolean;
  load(): Promise<Mark[]>;
  /** 모두 적거나 모두 적지 않는다. 하지 못하면 던진다. 다른 탭이 그 부재에 따로 적은 것이 있으면 그 부재는 적지 않고 거기 있던 표시를 준다 */
  put(marks: readonly Mark[], photos?: ReadonlyMap<string, Blob>): Promise<Mark[]>;
  photo(name: string): Promise<Blob | null>;
  /** 어느 표시에도 없는 사진을 지운다 */
  sweep(): Promise<void>;
}

/** 메모리에만 */
export class BriefShelf implements Shelf {
  readonly brief = true;
  private readonly marks = new Map<string, Mark>();
  private readonly photos = new Map<string, Blob>();
  load(): Promise<Mark[]> {
    return Promise.resolve([...this.marks.values()]);
  }
  put(marks: readonly Mark[], photos: ReadonlyMap<string, Blob> = new Map()): Promise<Mark[]> {
    for (const m of marks) this.marks.set(m.key, m);
    for (const [k, b] of photos) this.photos.set(k, b);
    return Promise.resolve([]);
  }
  photo(name: string): Promise<Blob | null> {
    return Promise.resolve(this.photos.get(name) ?? null);
  }
  sweep(): Promise<void> {
    const kept = new Set([...this.marks.values()].flatMap((m) => m.photos));
    for (const k of [...this.photos.keys()]) if (!kept.has(k)) this.photos.delete(k);
    return Promise.resolve();
  }
}

const asked = <T>(r: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => ((r.onsuccess = () => resolve(r.result)), (r.onerror = () => reject(r.error ?? new Error('indexedDB')))));
const done = (t: IDBTransaction): Promise<void> => new Promise((resolve, reject) => ((t.oncomplete = () => resolve()), (t.onerror = t.onabort = () => reject(t.error ?? new Error('indexedDB')))));

class KeptShelf implements Shelf {
  readonly brief = false;
  constructor(private readonly db: IDBDatabase, private readonly project: string) {}
  private get range(): IDBKeyRange {
    // 열쇠는 [프로젝트, 이름]이고 글은 늘 빈 배열보다 앞이다
    return IDBKeyRange.bound([this.project], [this.project, []]);
  }
  async load(): Promise<Mark[]> {
    return ((await asked(this.db.transaction('marks').objectStore('marks').getAll(this.range))) as unknown[]).flatMap((x) => markIn(x) ?? []);
  }
  async put(marks: readonly Mark[], photos: ReadonlyMap<string, Blob> = new Map()): Promise<Mark[]> {
    const t = this.db.transaction(['marks', 'photos'], 'readwrite', { durability: 'strict' });
    const end = done(t);
    const strays: Mark[] = [];
    const work = async (): Promise<void> => {
      for (const m of marks) {
        const old = markIn(await asked(t.objectStore('marks').get([this.project, m.key]) as IDBRequest<unknown>));
        if (old && old.id !== m.id && !m.was.includes(old.id)) strays.push(old);
        else t.objectStore('marks').put(m, [this.project, m.key]);
      }
      for (const [k, b] of photos) t.objectStore('photos').put(b, [this.project, k]);
    };
    // 거래가 물러나면 묻던 것도 함께 실패한다: 거래의 까닭을 던진다
    await Promise.all([end, work().catch(() => undefined)]);
    return strays;
  }
  async photo(name: string): Promise<Blob | null> {
    return ((await asked(this.db.transaction('photos').objectStore('photos').get([this.project, name]))) as Blob | undefined) ?? null;
  }
  async sweep(): Promise<void> {
    const t = this.db.transaction(['marks', 'photos'], 'readwrite');
    const end = done(t);
    const marks = (await asked(t.objectStore('marks').getAll(this.range))) as unknown[];
    const kept = new Set(marks.flatMap((x) => markIn(x)?.photos ?? []));
    // 읽지 못한 표시가 하나라도 있으면 그 사진일 수 있어 지우지 않는다
    if (marks.every((x) => markIn(x))) for (const k of (await asked(t.objectStore('photos').getAllKeys(this.range))) as [string, string][]) if (!kept.has(k[1])) t.objectStore('photos').delete(k);
    await end;
  }
}

/** 프로젝트의 선반. 프로젝트를 모르거나 IndexedDB를 열지 못하면 메모리의 것이다 */
export async function openShelf(project: string): Promise<Shelf> {
  try {
    if (!project || typeof indexedDB === 'undefined') return new BriefShelf();
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('marks');
      r.result.createObjectStore('photos');
    };
    return new KeptShelf(await asked(r), project);
  } catch {
    return new BriefShelf();
  }
}
