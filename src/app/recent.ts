/**
 * 최근 문서: 연 파일을 이 브라우저의 IndexedDB(opencad-ifc)에 사본으로 둔다(서버로 보내지 않는다).
 * 목록(recent: id·이름·크기·시각)과 바이트(recent-data)를 따로 둔다 — 목록만 읽을 때 큰 파일을 꺼내지 않게.
 * IndexedDB가 없거나 막힌 환경(비공개 창·jsdom)에서는 빈 목록이고 저장은 조용히 건너뛴다.
 */
export const RECENT_DB = 'opencad-ifc';
export const RECENT_MAX = 8;
/** 이보다 큰 파일은 사본을 두지 않는다(저장 공간) */
export const RECENT_MAX_BYTES = 80 * 1024 * 1024;

export interface RecentEntry {
  id: string;
  name: string;
  size: number;
  time: number;
}

function idb(): IDBFactory | null {
  try {
    return typeof indexedDB !== 'undefined' ? indexedDB : null;
  } catch {
    return null;
  }
}

function open(): Promise<IDBDatabase | null> {
  const f = idb();
  if (!f) return Promise.resolve(null);
  return new Promise((resolve) => {
    let req: IDBOpenDBRequest;
    try {
      req = f.open(RECENT_DB, 1);
    } catch {
      resolve(null);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('recent')) db.createObjectStore('recent', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('recent-data')) db.createObjectStore('recent-data');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
}

function done(t: IDBTransaction): Promise<boolean> {
  return new Promise((resolve) => {
    t.oncomplete = () => resolve(true);
    t.onerror = t.onabort = () => resolve(false);
  });
}

/** 최근 목록(새것부터) */
export async function listRecent(): Promise<RecentEntry[]> {
  const db = await open();
  if (!db) return [];
  try {
    const t = db.transaction('recent', 'readonly');
    const req = t.objectStore('recent').getAll();
    const all = await new Promise<RecentEntry[]>((resolve) => {
      req.onsuccess = () => resolve((req.result as RecentEntry[]) ?? []);
      req.onerror = () => resolve([]);
    });
    return all.sort((a, b) => b.time - a.time);
  } catch {
    return [];
  } finally {
    db.close();
  }
}

/** 파일을 최근 목록 맨 앞에(너무 크면 건너뛴다). 넘치는 오래된 것은 지운다 */
export async function rememberFile(file: Blob, name: string): Promise<boolean> {
  if (file.size > RECENT_MAX_BYTES) return false;
  const db = await open();
  if (!db) return false;
  try {
    const id = `${name}:${file.size}`;
    const old = await listRecentFrom(db);
    const t = db.transaction(['recent', 'recent-data'], 'readwrite');
    t.objectStore('recent-data').put(file, id);
    t.objectStore('recent').put({ id, name, size: file.size, time: Date.now() } satisfies RecentEntry);
    for (const e of old.filter((e) => e.id !== id).slice(RECENT_MAX - 1)) {
      t.objectStore('recent').delete(e.id);
      t.objectStore('recent-data').delete(e.id);
    }
    return await done(t);
  } catch {
    return false;
  } finally {
    db.close();
  }
}

async function listRecentFrom(db: IDBDatabase): Promise<RecentEntry[]> {
  const t = db.transaction('recent', 'readonly');
  const req = t.objectStore('recent').getAll();
  const all = await new Promise<RecentEntry[]>((resolve) => {
    req.onsuccess = () => resolve((req.result as RecentEntry[]) ?? []);
    req.onerror = () => resolve([]);
  });
  return all.sort((a, b) => b.time - a.time);
}

/** 사본 꺼내기(없으면 null) */
export async function loadRecent(id: string): Promise<Blob | null> {
  const db = await open();
  if (!db) return null;
  try {
    const t = db.transaction('recent-data', 'readonly');
    const req = t.objectStore('recent-data').get(id);
    return await new Promise<Blob | null>((resolve) => {
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  } finally {
    db.close();
  }
}

/** 하나(id) 또는 모두(null) 지우기 */
export async function forgetRecent(id: string | null): Promise<void> {
  const db = await open();
  if (!db) return;
  try {
    const t = db.transaction(['recent', 'recent-data'], 'readwrite');
    if (id === null) {
      t.objectStore('recent').clear();
      t.objectStore('recent-data').clear();
    } else {
      t.objectStore('recent').delete(id);
      t.objectStore('recent-data').delete(id);
    }
    await done(t);
  } catch {
    /* 지우지 못함 — 목록은 그대로 */
  } finally {
    db.close();
  }
}
