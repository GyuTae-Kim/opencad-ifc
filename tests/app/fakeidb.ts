/**
 * 두 탭이 나눠 쓰는 IndexedDB와 BroadcastChannel의 흉내(104차 — inspectstore.ts의 KeptShelf를 시험한다): 메모리에 두고, 쓰는 거래는 차례대로 하나씩 돈다. 물러난 거래는 하나도 적지 않는다.
 * 진짜 브라우저의 두 탭에서 본 것은 README에 있다
 */
type Key = [string, string];
const text = (k: Key): string => JSON.stringify(k);
const later = (f: () => void): void => void Promise.resolve().then(f);

export class FakeDisk {
  readonly stores = new Map<string, Map<string, unknown>>();
  /** 참이면 쓰는 거래가 모두 물러난다(저장 공간이 모자람) */
  full = false;
  private turn: Promise<void> = Promise.resolve();
  /** 전역에 놓을 것들 */
  readonly globals = {
    indexedDB: { open: () => this.request((r) => (this.stores.size ? null : r.onupgradeneeded?.(), this)) },
    IDBKeyRange: { bound: (from: [string]) => from[0] },
    BroadcastChannel: Object.assign(class extends FakeLine {}, {}),
  };
  private request(run: (r: { onupgradeneeded?: () => void }) => unknown): object {
    const r: { result?: unknown; onsuccess?: () => void; onupgradeneeded?: () => void } = { result: this };
    later(() => ((r.result = run(r)), r.onsuccess?.()));
    return r;
  }
  createObjectStore(name: string): void {
    this.stores.set(name, new Map());
  }
  transaction(_names: string | string[], mode = 'readonly'): object {
    const t: { oncomplete?: () => void; onabort?: () => void; error?: Error; objectStore(name: string): object } = {
      objectStore: (name) => {
        const own = (): Map<string, unknown> => draft.get(name)!;
        const ask = (run: () => unknown): object => {
          const r: { result?: unknown; onsuccess?: () => void } = {};
          open++;
          void started.then(() => ((r.result = run()), r.onsuccess?.(), later(() => later(() => (--open || finish())))));
          return r;
        };
        const inside = (project: string): [string, unknown][] => [...own()].filter(([k]) => (JSON.parse(k) as Key)[0] === project);
        return {
          get: (k: Key) => ask(() => structuredClone(own().get(text(k)))),
          getAll: (project: string) => ask(() => inside(project).map(([, v]) => structuredClone(v))),
          getAllKeys: (project: string) => ask(() => inside(project).map(([k]) => JSON.parse(k) as Key)),
          put: (v: unknown, k: Key) => ask(() => own().set(text(k), v instanceof Blob ? v : structuredClone(v))),
          delete: (k: Key) => ask(() => own().delete(text(k))),
        };
      },
    };
    let open = 0;
    let draft = new Map<string, Map<string, unknown>>();
    let finish = (): void => undefined;
    const ended = new Promise<void>((resolve) => (finish = resolve));
    const started = (mode === 'readwrite' ? this.turn : Promise.resolve()).then(() => void (draft = new Map([...this.stores].map(([k, m]) => [k, new Map(m)]))));
    if (mode === 'readwrite') this.turn = ended;
    void ended.then(() => {
      if (mode === 'readwrite' && this.full) return (t.error = new DOMException('full', 'QuotaExceededError')), t.onabort?.();
      if (mode === 'readwrite') for (const [k, m] of draft) this.stores.set(k, m);
      t.oncomplete?.();
    });
    return t;
  }
}
/** 같은 이름의 줄에 있는 다른 탭들에게 준다 */
class FakeLine {
  private static readonly all = new Set<FakeLine>();
  onmessage?: (e: { data: unknown }) => void;
  constructor(private readonly name: string) {
    FakeLine.all.add(this);
  }
  postMessage(data: unknown): void {
    for (const l of FakeLine.all) if (l !== this && l.name === this.name) later(() => l.onmessage?.({ data: structuredClone(data) }));
  }
  close(): void {
    FakeLine.all.delete(this);
  }
}
