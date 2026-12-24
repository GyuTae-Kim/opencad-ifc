/**
 * 형상을 여러 워커가 나눠 만들기(74차). 모델 워커가 도우미 워커들을 띄우고, 제품을 묶음으로 나눠 준 뒤 스스로도 만든다.
 *
 * - 도우미는 같은 워커 파일이고(model.worker.ts), 파일의 바이트와 다 훑은 색인의 사본을 받아 같은 저장소를 세운다. 배치·색·형상을 만드는 코드와
 *   보는 자료가 모두 같으므로 제품마다의 답도 같다. 이 사이트는 응답 머리를 정할 수 없어 SharedArrayBuffer는 쓰지 못한다: 사본은 도우미마다 하나다.
 * - 묶음은 처음에 모두 나눠 준다. 모델 워커가 트리를 짓느라 답하지 못하는 동안에도 도우미가 놀지 않는다. 제 몫을 마친 쪽(모델 워커도)은 가장 많이 남은
 *   도우미의 끝에서 하나씩 가져온다.
 * - 화면에는 묶음의 차례대로 보낸다. 누가 먼저 마쳤는지와 상관없이 늘 같은 차례다.
 * - 혼자 만든 것과 달라질 수 있는 제품(geom/jobs.ts again)은 여기서 정하지 않고 again에 모은다. 세션이 도우미를 모두 끝낸 뒤 차례대로 다시 만든다.
 * - 도우미가 죽으면(메모리 부족 등) 그 몫을 나머지가 나눠 만든다. 아무 말 없이 멈춘 도우미의 것도 STALL_MS 뒤에는 모델 워커가 만든다.
 */
import type { ExpressId, GeometryBatch, SchemaId } from '../contracts';
import type { WorkerLike } from '../app/client';
import { buildProducts, itemStyle, planProductJob, productBody, resendShared, type GeomOptions } from '../ifc/geom';
import { createStore, ifcRawDecoder, type IfcStore } from '../ifc/parse';
import { loadSchema } from '../ifc/schema';
import { StepFile, type StepIndex, StepRef } from '../kernel/part21';

/** 만든 묶음: 그물 묶음들과, 혼자 만든 것과 다를 수 있어 넣지 않은 제품 */
export interface MadeUnit {
  batches: GeometryBatch[];
  again: ExpressId[];
}
/** 모델 워커 → 도우미 */
export type ToHelper =
  /** 파일의 사본(한 번) */
  | { t: 'help'; bytes: Uint8Array; index: StepIndex; schema: SchemaId; cache: number }
  /** 만들 묶음들(차례대로) */
  | { t: 'units'; units: (readonly [n: number, ids: ExpressId[]])[]; geom: GeomOptions }
  /** 다른 쪽이 가져간 묶음 */
  | { t: 'drop'; n: number };
/** 도우미 → 모델 워커. lost: 더 만들지 못한다 */
export type FromHelper = { t: 'made'; n: number; made: MadeUnit } | { t: 'lost' };

/**
 * 파일이 이만큼 커질 때마다 도우미를 하나씩 더 쓴다. 이보다 작으면 나누지 않는다. 도우미마다 저장소를 세우고 코드를 데우는 값이 들어,
 * 10 MB 파일에서 넷을 띄우면 혼자일 때보다 느렸다
 */
export const SPLIT_BYTES = 8 * 2 ** 20;
/** 한 묶음의 제품 수 */
const UNIT = 64;
/** 이만큼 만들 때마다 쉬어, 그 사이 온 메시지를 받는다(ms) */
const SLICE_MS = 30;
/** 이만큼 아무 답이 없으면 도우미가 만들던 것을 모델 워커가 만든다(ms) */
const STALL_MS = 10_000;
/** 파일 바이트에 견준 사본의 크기: 색인이 개체마다 24바이트쯤(개체 하나가 60바이트 안팎) */
const COPY = 1.4;

/** 도우미의 수. 사본의 합이 기기 메모리(모르면 8 GB)의 1/8을 넘지 않게 한다 */
export function crewSize(bytes: number, most: number, memory = (globalThis.navigator as { deviceMemory?: number } | undefined)?.deviceMemory ?? 8): number {
  return Math.min(most, Math.floor(bytes / SPLIT_BYTES), Math.floor((memory * 2 ** 27) / (bytes * COPY)));
}

function now(): number {
  return performance.now();
}

/** 온 메시지를 받을 틈. setTimeout은 거듭 부르면 4 ms씩 쉰다 */
function breathe(): Promise<void> {
  return new Promise((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      done();
    };
    port2.postMessage(0);
  });
}

function safe<T>(f: () => T): T | null {
  try {
    return f();
  } catch {
    return null;
  }
}

/** i번째 제품부터 ms 동안 만든 묶음과 다음 제품의 차례. again은 geom/jobs.ts buildProducts와 같다. 묶음을 통째로 못 만들었으면 null */
export function buildSlice(store: IfcStore, ids: readonly ExpressId[], i: number, geom: GeomOptions, ms: number, again?: ExpressId[]): { batch: GeometryBatch | null; next: number } {
  const start = now();
  let next = i;
  const jobs = function* () {
    while (next < ids.length && (next === i || now() - start < ms)) {
      const id = ids[next++]!;
      const job = safe(() => planProductJob(store, id, geom));
      if (job) yield job;
    }
  };
  return { batch: safe(() => buildProducts(store, jobs(), geom, again)), next };
}

/**
 * 묶음 하나. 쉴 때마다 go를 물어 거짓이면 그만두고 null. 쓰는 사상의 그물을 묶음마다 모두 싣는다: 묶음은 만든 차례와 다르게 보내질 수 있어,
 * 앞서 만든 묶음에 실었다고 빼면 그물이 조각보다 늦게 갈 수 있다(같은 것이 여러 번 온 것은 session.ts가 거른다)
 */
async function makeUnit(store: IfcStore, ids: readonly ExpressId[], geom: GeomOptions, go: () => boolean): Promise<MadeUnit | null> {
  const made: MadeUnit = { batches: [], again: [] };
  resendShared(store);
  for (let i = 0; i < ids.length; ) {
    const { batch, next } = buildSlice(store, ids, i, geom, SLICE_MS, made.again);
    if (batch) made.batches.push(batch);
    else for (const id of ids.slice(i, next)) made.again.push(id);
    i = next;
    await breathe();
    if (!go()) return null;
  }
  return made;
}

const refAt = (store: IfcStore, id: ExpressId, k: number): ExpressId => {
  const v = store.get(id)?.args[k];
  return v instanceof StepRef ? v.id : 0;
};

/** 제품의 Body에 바로 든 첫 사상(IfcRepresentationMap). 없으면 0 */
function firstMap(store: IfcStore, id: ExpressId): ExpressId {
  const item = safe(() => productBody(store, id))?.items.find((it) => store.typeName(it) === 'IFCMAPPEDITEM');
  return item ? refAt(store, item, 0) : 0;
}

/** 제품의 Body가 쓰는 사상 모두(사상 안의 사상까지) */
export function mapsOf(store: IfcStore, id: ExpressId): Set<ExpressId> {
  const maps = new Set<ExpressId>();
  const walk = (items: readonly unknown[]): void => {
    for (const it of items) {
      const item = it instanceof StepRef ? it.id : 0;
      const map = store.typeName(item) === 'IFCMAPPEDITEM' ? refAt(store, item, 0) : 0;
      if (!map || maps.has(map)) continue;
      maps.add(map);
      // IfcRepresentationMap(MappingOrigin, MappedRepresentation) → IfcShapeRepresentation(…, Items)
      const inner = store.get(refAt(store, map, 1))?.args[3];
      if (Array.isArray(inner)) walk(inner);
    }
  };
  walk((safe(() => productBody(store, id))?.items ?? []).map((it) => new StepRef(it)));
  return maps;
}

/**
 * 제품들을 묶음으로 나눈다(tiers = 보일 차례의 무리 — 무리를 넘어 섞지 않는다). 같은 사상을 쓰는 제품은 한 묶음에 모은다: 사상의 그물은 워커마다
 * 따로 만들어야 하므로, 흩어 두면 가구나 창처럼 형식의 형상을 나눠 쓰는 모형에서 같은 그물을 도우미 수만큼 만든다
 */
export function unitsOf(store: IfcStore, tiers: readonly (readonly ExpressId[])[]): ExpressId[][] {
  const units: ExpressId[][] = [];
  for (const tier of tiers) {
    const open = new Map<ExpressId, ExpressId[]>();
    for (const id of tier) {
      const map = firstMap(store, id);
      let unit = open.get(map);
      if (!unit || unit.length === UNIT) {
        open.set(map, (unit = []));
        units.push(unit);
      }
      unit.push(id);
    }
  }
  return units;
}

interface Mate {
  port: WorkerLike;
  /** 맡아서 아직 답하지 않은 묶음(만드는 차례 — 첫째는 만드는 중) */
  mine: number[];
}

export class Crew {
  private mates: Mate[] = [];
  units: ExpressId[][] = [];
  private geom: GeomOptions = { lengthToMetre: 1, angleToRad: 1, shift: [0, 0, 0] };
  private made: (MadeUnit | undefined)[] = [];
  /** 맡은 이가 없는 묶음 */
  private loose: number[] = [];
  /** 다음에 화면에 보낼 묶음 */
  private next = 0;
  private emit: ((made: MadeUnit, size: number) => void) | undefined;
  private wake: (() => void) | undefined;
  /** 하나에게 차례대로 다시 만들게 할 제품 */
  readonly again: ExpressId[] = [];

  /** 도우미를 먼저 띄워 둔다(파일을 훑는 동안 코드를 읽는다). 워커 안에서 워커를 띄우지 못하는 브라우저에서는 하나도 없다(size) */
  constructor(spawn: () => WorkerLike, count: number) {
    for (let k = 0; k < count; k++) {
      const port = safe(spawn);
      if (!port) break;
      const mate: Mate = { port, mine: [] };
      const lost = () => this.lose(mate);
      port.onmessage = (ev) => {
        const m = ev.data as FromHelper;
        // 만들지 못한다는 답이거나, 잡지 못한 오류(model.worker.ts)
        if (m.t !== 'made') return lost();
        const at = mate.mine.indexOf(m.n);
        if (at >= 0) mate.mine.splice(at, 1);
        this.put(m.n, m.made);
        this.feed();
      };
      port.onerror = (ev) => {
        ev.preventDefault?.();
        lost();
      };
      port.onmessageerror = lost;
      this.mates.push(mate);
    }
  }

  get size(): number {
    return this.mates.length;
  }

  /** 파일의 사본을 넘긴다. 묶음을 나누는 동안 도우미는 저장소를 세워 둔다 */
  lend({ file, schemaId: schema }: IfcStore): void {
    const { bytes, index } = file;
    // 해석한 개체를 기억하는 수는 모두 합쳐 혼자일 때와 같게(kernel StepFile 기본 400,000)
    const cache = Math.ceil(400_000 / (this.mates.length + 1));
    for (const mate of [...this.mates]) this.tell(mate, { t: 'help', bytes, index, schema, cache });
  }

  /** 묶음을 모두 나눠 준다 */
  begin(units: ExpressId[][], geom: GeomOptions): void {
    this.units = units;
    this.geom = geom;
    this.made = new Array<undefined>(units.length);
    const share = this.mates.length;
    if (!share) this.loose = units.map((_, n) => n);
    for (const [k, mate] of [...this.mates].entries()) this.give(mate, units.flatMap((_, n) => (n % share === k ? [n] : [])));
  }

  /** 다 만들거나 go가 거짓이 될 때까지 함께 만든다. 묶음은 차례대로 emit에 준다(size = 그 묶음의 제품 수) */
  async run(store: IfcStore, go: () => boolean, emit: (made: MadeUnit, size: number) => void): Promise<void> {
    this.emit = emit;
    this.flush();
    while (this.next < this.units.length && go()) {
      const n = this.steal();
      if (n < 0) await this.rest();
      else {
        const made = await makeUnit(store, this.units[n]!, this.geom, () => go() && !this.made[n]);
        if (made) this.put(n, made);
      }
    }
  }

  /** 기다리는 것을 깨운다(그만두기) */
  nudge(): void {
    this.wake?.();
  }

  stop(): void {
    for (const { port } of this.mates) safe(() => port.terminate());
    this.mates = [];
  }

  private give(mate: Mate, list: number[]): void {
    for (const n of list) mate.mine.push(n);
    this.tell(mate, { t: 'units', units: list.map((n) => [n, this.units[n]!]), geom: this.geom });
  }

  private tell(mate: Mate, msg: ToHelper): void {
    try {
      mate.port.postMessage(msg);
    } catch {
      // 사본을 둘 메모리가 없다
      this.lose(mate);
    }
  }

  private lose(mate: Mate): void {
    if (!this.mates.includes(mate)) return;
    this.mates = this.mates.filter((m) => m !== mate);
    safe(() => mate.port.terminate());
    for (const n of mate.mine) this.loose.push(n);
    this.feed();
    this.wake?.();
  }

  private put(n: number, made: MadeUnit): void {
    if (!this.made[n]) this.made[n] = made;
    this.flush();
    this.wake?.();
  }

  private flush(): void {
    for (let made; this.emit && (made = this.made[this.next]); this.next++) {
      for (const id of made.again) this.again.push(id);
      this.emit(made, this.units[this.next]!.length);
      // 보낸 그물을 쥐고 있지 않는다
      this.made[this.next] = { batches: [], again: [] };
    }
  }

  /** 맡을 묶음: 임자 없는 것, 없으면 가장 많이 남은 도우미의 끝에서(만드는 중인 것은 두고). 없으면 −1 */
  private steal(): number {
    for (let n; (n = this.loose.shift()) !== undefined; ) if (!this.made[n]) return n;
    const rich = this.mates.reduce<Mate | undefined>((a, b) => (b.mine.length > (a?.mine.length ?? 1) ? b : a), undefined);
    const n = rich?.mine.pop();
    if (n === undefined) return -1;
    this.tell(rich!, { t: 'drop', n });
    return n;
  }

  /** 제 몫을 마친 도우미에게 더 준다 */
  private feed(): void {
    for (const mate of [...this.mates])
      if (!mate.mine.length) {
        const n = this.steal();
        if (n < 0) return;
        this.give(mate, [n]);
      }
  }

  /** 도우미의 답이 올 때까지 쉰다 */
  private rest(): Promise<void> {
    return new Promise((done) => {
      const timer = setTimeout(() => {
        for (const mate of this.mates) for (const n of mate.mine.splice(0)) this.loose.push(n);
        this.wake?.();
      }, STALL_MS);
      this.wake = () => {
        clearTimeout(timer);
        this.wake = undefined;
        done();
      };
    });
  }
}

/** 도우미 워커의 본체(Worker 전역 없이 시험할 수 있게 따로 둔다) */
export class Helper {
  private store: IfcStore | undefined;
  private geom: GeomOptions | undefined;
  private queue: (readonly [n: number, ids: ExpressId[]])[] = [];
  private busy = false;

  constructor(private readonly post: (msg: FromHelper, transfer: Transferable[]) => void) {}

  receive(m: ToHelper): Promise<void> {
    return this.handle(m).catch(() => this.post({ t: 'lost' }, []));
  }

  private async handle(m: ToHelper): Promise<void> {
    if (m.t === 'help') {
      const file = new StepFile(m.bytes, { index: m.index, decodeRaw: ifcRawDecoder(m.bytes), cacheLimit: m.cache });
      this.store = createStore(file, await loadSchema(m.schema));
      // 묶음을 받기 전에 관계와 스타일의 표를 지어 둔다
      void this.store.links;
      itemStyle(this.store, 0);
    } else if (m.t === 'units') {
      this.geom = m.geom;
      for (const unit of m.units) this.queue.push(unit);
    } else this.queue = this.queue.filter(([n]) => n !== m.n);
    if (this.busy || !this.store) return;
    this.busy = true;
    for (let unit; (unit = this.queue.shift()); ) {
      const [n, ids] = unit;
      const made = (await makeUnit(this.store, ids, this.geom!, () => true))!;
      this.post({ t: 'made', n, made }, made.batches.flatMap(batchTransfers));
    }
    this.busy = false;
  }
}

/** 묶음의 큰 버퍼들(서로 다른 ArrayBuffer만 한 번씩) */
export function batchTransfers(batch: GeometryBatch): Transferable[] {
  const seen = new Set<ArrayBufferLike>();
  const add = (v: ArrayBufferView | undefined) => {
    if (v && v.buffer instanceof ArrayBuffer) seen.add(v.buffer);
  };
  for (const m of batch.meshes) {
    add(m.positions);
    add(m.normals);
    add(m.indices);
    add(m.edges);
    add(m.colors);
  }
  for (const p of batch.products) {
    add(p.bbox);
    for (const piece of p.pieces) add(piece.matrix);
  }
  return [...seen] as Transferable[];
}
