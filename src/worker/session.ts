/**
 * 모델 워커의 본체(Worker 전역 없이 시험할 수 있게 따로 둔다). 화면(src/app/client.ts)이 보내는 ToModel을 받아
 * 열기 → 색인(ModelIndexData) → 형상 묶음(GeometryBatch) → geometryDone 순서로 답하고, 질의·편집·저장을 처리한다.
 *
 * 형상은 묶음마다 잠깐씩 쉬어 취소 메시지를 받을 틈을 둔다. 큰 파일이면 도우미 워커들과 나눠 만든다(74차 — crew.ts). 형상을 묻는 다른 것
 * (수량·간섭·견주기 등)은 이 워커 혼자 답한다.
 */
import type { AssetList, CellColumn, CellRow, ClearShape, DrainFact, EditCommand, ExpressId, ExtrasPart, FireFacts, FixtureFact, FromGeom, FromModel, GeometryBatch, IdsCandidates, IdsChecked, JoineryList, ModelId, ModelIndexData, PlanSymbols, PropPath, Query, RoomList, SitePlace, StairFact, StandAxes, StandFact, TaskPlan, ThermalFacts, ToModel, Weights } from '../contracts';
import type { WorkerLike } from '../app/client';
import { createStore, IfcOpenError, openIfc, unpackIfc, type IfcStore } from '../ifc/parse';
import { buildModelIndex, colorBy, colorTargets, elementInfo, groupLists, groupMembers, invalidateModel, mapConversion, mapSet, modelUnits, planSymbols, sceneMap, schedule, search, ties, trueNorth } from '../ifc/model';
import { isA } from '../ifc/model/util';
import { contextWcs, gridLines, modelContext, productAnchor, productMatrix, resetGeometrySession, sharedMap, worldMatrix, type GeomOptions } from '../ifc/geom';
import { identity, transformPoint } from '../kernel/math';
import { digest, drawnShapes, mended, shapeSamples, type Prints } from '../ifc/compare';
import { Writer } from '../ifc/write';
import { batchTransfers, buildSlice, Crew, crewSize, mapsOf, unitsOf } from './crew';
import type { QuantityBook } from './quantity';

type IdsQuery = Extract<Query, { q: 'idsFind' | 'idsCheck' }>;
type MeasureQuery = Extract<Query, { q: 'measure' | 'overlap' | 'solids' | 'layers' | 'walls' | 'frames' | 'decks' | 'services' }>;
type MergeQuery = Extract<Query, { q: 'merge' }>;
type ExtrasQuery = Extract<Query, { q: 'extras' | 'joinery' | 'rooms' | 'planSymbols' | 'stairs' | 'densities' | 'weights' | 'tasks' | 'thermal' | 'fire' | 'fixtures' | 'drains' | 'stands' | 'assets' | 'places' | 'cellColumns' | 'cells' }>;
export type Post = (msg: FromModel | FromGeom, transfer?: Transferable[]) => void;

/** 한 묶음의 시간 상한(ms) — 넘으면 보내고 잠깐 쉰다 */
const BATCH_MS = 60;
/** 이보다 먼 모형은 원점을 옮겨 float32 정밀도를 지킨다(m) */
const SHIFT_LIMIT = 1000;
/** 이동을 정하려고 자리를 보는 제품 수 */
const SHIFT_SAMPLE = 256;

/** 먼저 보일 클래스(큰 구조재) — 나머지는 뒤에, 공간은 맨 끝에 */
const FIRST = ['IFCWALL', 'IFCSLAB', 'IFCCOLUMN', 'IFCBEAM', 'IFCROOF', 'IFCFOOTING', 'IFCCURTAINWALL', 'IFCSTAIR', 'IFCRAMP', 'IFCPLATE', 'IFCMEMBER'];
/** 형상을 따로 만들지 않는 것: 개구부는 숙주에서 빼기만 한다 */
const SKIP = ['IFCOPENINGELEMENT', 'IFCVOIDINGFEATURE'];

interface Opened {
  model: ModelId;
  req: number;
  store: IfcStore;
  bytes: Uint8Array;
  writer: Writer;
  geom: GeomOptions;
  /** 제품 배치의 원점(파일 길이 단위, WorldCoordinateSystem 포함). 배치가 없으면 null */
  origin: (id: ExpressId) => [number, number, number] | null;
  /** 두 판을 견주는 동안의 형상 정의 지문(39차) */
  prints: Prints;
  /** 형상에서 셈한 수량(53차 — 처음 물을 때 만든다) */
  book?: QuantityBook;
  /** 나눠 셈하는 일람표·색칠이 묻는 요소(다시 물을 때마다 고르지 않게) */
  asked?: { of: string; ids: ArrayLike<ExpressId> };
}

export class ModelSession {
  private doc: Opened | undefined;
  private readonly cancelled = new Set<number>();
  private queue: Promise<void> = Promise.resolve();

  /** 형상을 함께 만드는 중인 도우미들 */
  private crew: Crew | undefined;

  /** spawn: 도우미 워커 하나를 띄운다. 없으면 늘 혼자 만든다 */
  constructor(
    private readonly post: Post,
    private readonly spawn?: () => WorkerLike,
  ) {}

  /** 메시지 하나를 받는다. 취소는 바로, 나머지는 받은 차례대로 처리한다 */
  receive(msg: ToModel): Promise<void> {
    if (msg.t === 'cancel') {
      this.cancelled.add(msg.req);
      this.crew?.nudge();
      return Promise.resolve();
    }
    this.queue = this.queue.then(() => this.handle(msg)).catch(() => undefined);
    return this.queue;
  }

  private async handle(msg: Exclude<ToModel, { t: 'cancel' }>): Promise<void> {
    const req = 'req' in msg ? msg.req : 0;
    try {
      switch (msg.t) {
        case 'open':
          try {
            return await this.open(msg.req, msg.model, msg.name, msg.bytes, msg.opts);
          } finally {
            this.crew?.stop();
            this.crew = undefined;
          }
        case 'query': {
          const { q } = msg;
          const value = q.q === 'idsFind' || q.q === 'idsCheck' ? await this.ids(q) : q.q === 'measure' || q.q === 'overlap' || q.q === 'solids' || q.q === 'layers' || q.q === 'walls' || q.q === 'frames' || q.q === 'decks' || q.q === 'services' ? await this.measure(q) : q.q === 'merge' ? await this.merge(q) : q.q === 'extras' ? await this.extras(q) : q.q === 'joinery' ? await this.joinery() : q.q === 'rooms' ? await this.rooms() : q.q === 'stairs' ? await this.stairs() : q.q === 'densities' ? await this.densities() : q.q === 'weights' ? await this.weights() : q.q === 'tasks' ? await this.tasks() : q.q === 'thermal' ? await this.thermal() : q.q === 'fire' ? await this.fire() : q.q === 'fixtures' ? await this.fixtures() : q.q === 'drains' ? await this.drains() : q.q === 'stands' ? await this.stands(q) : q.q === 'assets' ? await this.assets() : q.q === 'places' ? await this.places() : q.q === 'cellColumns' || q.q === 'cells' ? await this.cells(q) : q.q === 'planSymbols' ? await this.symbols(q.ids) : ((await this.gauged(q)) ?? this.query(q));
          return this.post({ t: 'result', req, value }, q.q === 'meshes' || q.q === 'mend' ? batchTransfers(value as GeometryBatch) : transfersOf(this.lastTransfer));
        }
        case 'edit':
          return this.edit(req, (w) => w.apply(msg.cmd as EditCommand));
        case 'undo':
          return this.edit(req, (w) => w.undo());
        case 'redo':
          return this.edit(req, (w) => w.redo());
        case 'save':
          return await this.save(req, msg.opts.zip, msg.opts.touchHeader);
        case 'markSaved': {
          const { writer } = this.need();
          writer.markSaved(msg.rev);
          return this.post({ t: 'result', req, value: writer.dirty });
        }
        case 'close':
          return this.close();
      }
    } catch (e) {
      this.post({ t: 'error', req, code: errorCode(e), message: errorMessage(e) });
    }
  }

  private lastTransfer: ArrayBufferView | undefined;

  private async open(req: number, model: ModelId, name: string, input: ArrayBuffer, { geometry, helpers = 0 }: { geometry: boolean; helpers?: number }): Promise<void> {
    this.close();
    const progress = (stage: 'unpack' | 'index' | 'model' | 'geometry', fraction: number) => this.post({ t: 'progress', req, stage, fraction });
    // 압축을 먼저 풀어 원본 바이트를 쥔다 — 저장(바이트 보존)에 그대로 쓴다
    const unpacked = await unpackIfc(new Uint8Array(input), (f) => progress('unpack', f));
    if (this.cancelled.has(req)) return this.finishCancel(req);
    const mates = geometry && this.spawn ? crewSize(unpacked.bytes.length, helpers) : 0;
    const crew = new Crew(this.spawn!, mates);
    if (crew.size) this.crew = crew;
    const opened = await openIfc(unpacked.bytes, { onProgress: (stage, f) => progress(stage, f) });
    if (this.cancelled.has(req)) return this.finishCancel(req);
    const store = opened.store;
    this.crew?.lend(store);
    // 형상 배율은 색인(lengthUnit — 측정 글이 장면 길이를 나눔)·속성·Qto와 같은 모형 단위 읽기로 정한다. 형상 쪽 도우미(geom readUnits)는
    // IfcProject.UnitsInContext만 보고 환산 배율이 깨진 피트를 1(m)로 두어, 모형 단위와 어긋나면 측정 값이 3.28배(ft)·1000배(mm)로 보였다
    const mu = modelUnits(store);
    const units = { lengthToMetre: mu.toMetre, angleToRad: mu.angle.toSI };
    progress('model', 0);
    const metres = (x: number, y: number, z: number): [number, number, number] => [x * units.lengthToMetre, y * units.lengthToMetre, z * units.lengthToMetre];
    // 층 높이·원점 거리도 형상과 같은 좌표에서: 배치 앞에 모형 맥락의 WorldCoordinateSystem을 곱한다(33차)
    const wcs = safe(() => contextWcs(store, modelContext(store)));
    const origin = (id: ExpressId): [number, number, number] | null => {
      const pl = refOf(store.attr(id, 'ObjectPlacement'));
      const m = pl ? safe(() => worldMatrix(store, pl)) : null;
      return m && transformPoint(wcs ?? identity(), [m[12]!, m[13]!, m[14]!]);
    };
    const translation = (id: ExpressId): [number, number, number] | null => {
      const o = origin(id);
      return o && metres(...o);
    };
    const shiftOf = (s: IfcStore): [number, number, number] =>
      sceneShift(s, (id) => {
        const p = safe(() => productAnchor(s, id));
        return p && metres(...p);
      });
    const geom: GeomOptions = { ...units, shift: [0, 0, 0], model };
    if (this.crew) {
      // 트리와 진단을 짓는 동안 도우미들이 먼저 만들기 시작한다. 여기서 읽은 배치는 따로 세운 저장소에만 남겨, 물린 배치를 끊는 자리가 전과 같게 한다
      const look = createStore(store.file, store.schema);
      geom.shift = shiftOf(look);
      this.crew.begin(unitsOf(look, productTiers(look)), geom);
    }
    const index = buildModelIndex(store, { model, name, placement: translation });
    index.shift = this.crew ? geom.shift : shiftOf(store);
    geom.shift = index.shift;
    const map = safe(() => mapConversion(store, modelContext(store)));
    if (map) index.map = sceneMap(store, map, index.shift);
    const north = safe(() => trueNorth(store, modelContext(store)));
    if (typeof north === 'number') index.north = north;
    const grids = safe(() => gridLines(store, { ...units, shift: index.shift }));
    if (grids?.length) index.grids = grids;
    // 배치는 원점인데 형상의 점에 먼 좌표를 적은 파일(제품마다 세지 않아 개수는 없다)
    if (Math.hypot(...index.shift) > 10_000 && !index.diagnostics.some((d) => d.code === 'farFromOrigin')) index.diagnostics.push({ code: 'farFromOrigin', level: 'warn', detail: '10 km' });
    // 열기 경고: 글은 화면 표(panels DIAGNOSTIC_TEXT)가 코드로 고르고 언어마다 옮긴다. 경고의 한국어 문장은 넘기지 않고 개수와
    // 파일 글(ZIP에서 연 항목 이름·파일 머리의 스키마 이름)만 둔다. 모델 진단이 이미 센 코드(잘린 파일)는 겹쳐 넣지 않는다
    // (ZIP 경고·연 항목 이름은 먼저 푼 unpacked에 있다 — openIfc는 이미 푼 바이트를 받는다)
    const counted = new Set(index.diagnostics.map((d) => d.code));
    for (const w of [...unpacked.warnings, ...opened.warnings]) {
      if (counted.has(w.code)) continue;
      counted.add(w.code);
      const d: ModelIndexData['diagnostics'][number] = { code: w.code, level: 'warn' };
      if (w.count !== undefined) d.count = w.count;
      const detail = w.code === 'zip-multiple' ? unpacked.entry : w.code === 'schema-alias' ? store.header.schemas.join(', ') : undefined;
      if (detail) d.detail = detail;
      index.diagnostics.push(d);
    }
    progress('model', 1);
    this.post({ t: 'index', req, data: index });
    const writer = new Writer(store, unpacked.bytes, { model, fileName: name });
    this.doc = { model, req, store, bytes: unpacked.bytes, writer, geom, origin, prints: new Map() };
    if (!geometry) {
      this.post({ t: 'geometryDone', req, products: 0, failed: 0 });
      return;
    }
    await this.geometry(req);
  }

  /** 제품들의 형상을 차례로 만들어 묶음마다 send에 준다. 그만두었으면 거짓 */
  private async build(req: number, ids: readonly ExpressId[], send: (batch: GeometryBatch | null, from: number, to: number) => void): Promise<boolean> {
    const doc = this.doc!;
    for (let i = 0; i < ids.length; ) {
      if (this.cancelled.has(req) || this.doc !== doc) return false;
      const { batch, next } = buildSlice(doc.store, ids, i, doc.geom, BATCH_MS);
      send(batch, i, next);
      i = next;
      await pause();
    }
    return true;
  }

  /** 제품 형상을 묶음으로 만들어 보낸다 */
  private async geometry(req: number): Promise<void> {
    const { store, model } = this.doc!;
    const { crew } = this;
    let products = 0;
    let failed = 0;
    let seq = 0;
    const send = (batch: GeometryBatch): void => {
      if (!batch.products.length && !batch.meshes.length) return;
      batch.seq = seq++;
      batch.model = model;
      products += batch.products.length;
      for (const p of batch.products) if (p.status === 'failed') failed++;
      this.post({ t: 'batch', batch }, batchTransfers(batch));
    };
    const progress = (fraction: number): void => this.post({ t: 'progress', req, stage: 'geometry', fraction });
    const ids = productTiers(store).flat();
    if (!crew) {
      const whole = await this.build(req, ids, (batch, from, to) => {
        if (batch) send(batch);
        else failed += to - from;
        progress(to / ids.length);
      });
      if (!whole) return this.finishCancel(req);
      return this.post({ t: 'geometryDone', req, products, failed });
    }
    // 사상의 그물은 워커마다 만들므로 같은 것이 여러 번 온다. 처음 것만 보낸다
    const sent = new Set<string>();
    const fresh = (batch: GeometryBatch): GeometryBatch => {
      batch.meshes = batch.meshes.filter((m) => !sent.has(m.key) && sent.add(m.key));
      return batch;
    };
    const go = (): boolean => !this.cancelled.has(req);
    let seen = 0;
    const count = (n: number): void => progress((seen += n) / ids.length);
    // 공유 그물마다, 혼자 만들 때 그것을 가장 먼저 쓰는 제품
    const rank = new Map(ids.map((id, k) => [id, k]));
    const first = new Map<string, ExpressId>();
    const note = ({ products }: GeometryBatch): void => {
      for (const { id, pieces } of products)
        for (const { mesh } of pieces) if (sharedMap(mesh) && !(rank.get(first.get(mesh) ?? 0)! < rank.get(id)!)) first.set(mesh, id);
    };
    await crew.run(store, go, (made, size) => {
      for (const batch of made.batches) {
        note(batch);
        send(fresh(batch));
      }
      count(size - made.again.length);
    });
    crew.stop();
    if (!go()) return this.finishCancel(req);
    if (!crew.again.length) return this.post({ t: 'geometryDone', req, products, failed });
    // 혼자 만든 것과 다를 수 있던 제품: 도우미가 모두 멈춘 뒤, 혼자 만들 때의 차례대로 다시 만든다. 이 제품들이 쓰는 사상을 처음 만든 다른 제품도
    // 제 차례에 함께 만든다(보내지는 않는다). 그래야 혼자 만들 때처럼 이미 만든 사상을 쓰고 제 시간을 거기에 쓰지 않는다
    const again = new Set(crew.again);
    const maps = new Set([...again].flatMap((id) => [...mapsOf(store, id)]));
    const early = new Set([...first].flatMap(([key, id]) => (maps.has(sharedMap(key)) ? [id] : [])));
    const redo = ids.filter((id) => again.has(id) || early.has(id));
    resetGeometrySession(store);
    const whole = await this.build(req, redo, (batch, from, to) => {
      const n = redo.slice(from, to).filter((id) => again.has(id)).length;
      count(n);
      if (!batch) return void (failed += n);
      const own = batch.products.filter((p) => !again.has(p.id)).map((p) => `${p.id}:`);
      batch.products = batch.products.filter((p) => again.has(p.id));
      batch.warnings = batch.warnings.filter((w) => again.has(w.id));
      batch.meshes = batch.meshes.filter((m) => !own.some((k) => m.key.startsWith(k)));
      send(fresh(batch));
    });
    if (!whole) return this.finishCancel(req);
    const order = Uint32Array.from(crew.units.flat());
    this.post({ t: 'geometryDone', req, products, failed, order }, [order.buffer]);
  }

  /** IDS 검사(40차): 셈은 처음 쓸 때 나눠 받는다 */
  private async ids(q: IdsQuery): Promise<IdsCandidates | IdsChecked> {
    const { idsCheck, idsFind } = await import('../ifc/ids/check');
    const { store } = this.need();
    if (q.q === 'idsFind') {
      const found = idsFind(store, q.applies);
      this.lastTransfer = found.ids;
      return found;
    }
    const checked = idsCheck(store, q.ids, q.applies, q.needs);
    this.lastTransfer = checked.applied;
    return checked;
  }

  /** 겹친 파일과 합쳐 저장하기(58차): 처음 쓸 때 나눠 받는다 */
  private async merge(q: MergeQuery): Promise<unknown> {
    const doc = this.need();
    const { mergeStep } = await import('../ifc/write/merge');
    this.lastTransfer = undefined;
    return mergeStep(doc.store, doc.writer, q.step);
  }

  /** GLB에 더할 속성(61차): 처음 쓸 때 나눠 받는다 */
  private async extras(q: Extract<ExtrasQuery, { q: 'extras' }>): Promise<ExtrasPart> {
    const { extrasOf } = await import('../ifc/model/extras');
    this.lastTransfer = undefined;
    return extrasOf(this.need().store, q.ids);
  }

  /** 창호표와 평면의 번호에 쓸 문과 창(80차): 처음 쓸 때 나눠 받는다 */
  private async joinery(): Promise<JoineryList> {
    const { joineryOf } = await import('../ifc/model/joinery');
    const doc = this.need();
    this.lastTransfer = undefined;
    return joineryOf(doc.store, doc.geom, (id) => this.placed(id), modelUnits(doc.store).toMetre);
  }
  /** 계단 상세도에 쓸 계단과 경사로(92차): 처음 쓸 때 나눠 받는다 */
  private async stairs(): Promise<StairFact[]> {
    const { stairFacts } = await import('../ifc/model/stairs');
    this.lastTransfer = undefined;
    return stairFacts(this.need().store);
  }
  /** 물량 내역서에 쓸 재질의 밀도(93차): 처음 쓸 때 나눠 받는다 */
  private async densities(): Promise<{ name: string; density: number }[]> {
    const { densities } = await import('../ifc/model/density');
    this.lastTransfer = undefined;
    return densities(this.need().store);
  }
  /** 견적에 쓸, 요소마다 적힌 무게와 파일의 화폐(99차): 처음 쓸 때 나눠 받는다 */
  private async weights(): Promise<Weights> {
    const { weightsOf } = await import('../ifc/model/density');
    this.lastTransfer = undefined;
    return weightsOf(this.need().store);
  }
  /** 공정표에 쓸, 파일에 든 일들(102차): 처음 쓸 때 나눠 받는다 */
  private async tasks(): Promise<TaskPlan> {
    const { taskPlan } = await import('../ifc/model/tasks');
    this.lastTransfer = undefined;
    return taskPlan(this.need().store);
  }
  /** 열관류율 표에 쓸, 파일에 적힌 열의 값(104차): 처음 쓸 때 나눠 받는다 */
  private async thermal(): Promise<ThermalFacts> {
    const { thermalFacts } = await import('../ifc/model/thermal');
    this.lastTransfer = undefined;
    return thermalFacts(this.need().store);
  }
  /** 방화구획도에 쓸, 파일에 적힌 등급과 빈 개구부(106차): 처음 쓸 때 나눠 받는다 */
  private async fire(): Promise<FireFacts> {
    const { fireFacts } = await import('../ifc/model/fire');
    const { store, geom } = this.need();
    this.lastTransfer = undefined;
    return fireFacts(store, geom);
  }
  /** 천장도에 쓸 등과 기구와 점검구(108차): 처음 쓸 때 나눠 받는다 */
  private async fixtures(): Promise<FixtureFact[]> {
    const { fixtureFacts } = await import('../ifc/model/ceiling');
    this.lastTransfer = undefined;
    return fixtureFacts(this.need().store);
  }
  /** 물매와 고이는 자리에 쓸 드레인(114차): 처음 쓸 때 나눠 받는다 */
  private async drains(): Promise<DrainFact[]> {
    const { drainFacts } = await import('../ifc/model/drains');
    this.lastTransfer = undefined;
    return drainFacts(this.need().store);
  }
  /** 비워 둘 자리에 쓸 형식과 틀의 축(121차)과 적힌 빈 자리(122차): 처음 쓸 때 나눠 받는다 */
  private async stands({ ids, clear }: Extract<ExtrasQuery, { q: 'stands' }>): Promise<StandFact[] | (StandAxes | null)[] | ClearShape[]> {
    const { clearShapes, standAxes, standFacts } = await import('../ifc/model/stands');
    this.lastTransfer = undefined;
    const { store, geom } = this.need();
    return !ids ? standFacts(store) : clear ? clearShapes(store, geom, ids) : standAxes(store, geom, ids);
  }
  /** 준공 인수인계 장부에 쓸 기기와 문과 창(111차): 처음 쓸 때 나눠 받는다 */
  private async assets(): Promise<AssetList> {
    const { assetFacts } = await import('../ifc/model/assets');
    this.lastTransfer = undefined;
    return assetFacts(this.need().store);
  }
  /** 대지에 적힌 위도와 경도(112차 해와 그늘): 처음 쓸 때 나눠 받는다 */
  private async places(): Promise<SitePlace[]> {
    const { sitePlaces } = await import('../ifc/model/place');
    this.lastTransfer = undefined;
    return sitePlaces(this.need().store);
  }
  /** 속성 표의 열과 칸(105차): 처음 쓸 때 나눠 받는다 */
  private async cells(q: Extract<ExtrasQuery, { q: 'cellColumns' | 'cells' }>): Promise<CellColumn[] | CellRow[]> {
    const { cellColumns, cellsOf } = await import('../ifc/model/cells');
    this.lastTransfer = undefined;
    const { store } = this.need();
    return q.q === 'cells' ? cellsOf(store, q.ids, q.columns) : cellColumns(store, q.ids, q.said);
  }
  /** 방의 마감표에 쓸 방들(82차): 처음 쓸 때 나눠 받는다 */
  private async rooms(): Promise<RoomList> {
    const { roomsOf } = await import('../ifc/model/rooms');
    const doc = this.need();
    this.lastTransfer = undefined;
    return roomsOf(doc.store, doc.geom);
  }
  /** 층 평면의 덧그림 자료(20차)와, 82차부터 그 벽들에 뚫린 네모가 아닌 개구부(셈은 벽을 물을 때만 나눠 받는다) */
  private async symbols(ids: Uint32Array): Promise<PlanSymbols> {
    const { store, geom } = this.need();
    this.lastTransfer = undefined;
    const out = planSymbols(store, ids, (id) => this.placed(id), modelUnits(store).toMetre);
    if (!ids.some((id) => store.has(id) && isA(store, id, 'IfcWall'))) return out;
    // 조각을 받지 못해도 문 열림과 방의 글자는 준다
    const part = await import('../ifc/model/joinery').catch(() => null);
    const holes = part?.wallHoles(store, geom, ids);
    return holes?.length ? { ...out, holes } : out;
  }
  /** 요소 배치의 세계 행렬(풀지 못하면 null) */
  private placed(id: ExpressId): ArrayLike<number> | null {
    const { store } = this.need();
    return refOf(store.attr(id, 'ObjectPlacement')) ? safe(() => productMatrix(store, id)) : null;
  }

  /** 형상에서 셈한 수량(53차): 셈은 처음 쓸 때 나눠 받는다 */
  private async book(): Promise<QuantityBook> {
    const doc = this.need();
    const { QuantityBook } = await import('./quantity');
    this.lastTransfer = undefined;
    return (doc.book ??= new QuantityBook(doc.store, doc.geom));
  }
  private async measure(q: MeasureQuery): Promise<unknown> {
    const book = await this.book();
    return q.q === 'overlap' ? book.overlap(q.ids, q.lines) : q.q === 'solids' ? book.solids(q.ids) : q.q === 'layers' ? book.layers(q.ids) : q.q === 'walls' ? book.walls() : q.q === 'frames' ? book.frames() : q.q === 'decks' ? book.decks() : q.q === 'services' ? book.services() : (book.step(q.ids, q.split) ?? book.answer(q.ids));
  }
  /** 형상 경로가 든 일람표·색칠과 재질마다 나눈 일람표(56차)면 그 요소들을 먼저 셈한다. 다 셈하기 전이면 그 진행(Measuring) */
  private async gauged(q: Exclude<Query, IdsQuery | MeasureQuery | MergeQuery | ExtrasQuery>): Promise<unknown> {
    const paths: PropPath[] = q.q === 'schedule' ? [...q.spec.groupBy, ...q.spec.columns, ...q.spec.sum] : q.q === 'colorBy' ? [q.path] : [];
    const split = q.q === 'schedule' && paths.some((p) => 'material' in p && p.material === 'part');
    if (!split && !paths.some((p) => 'shape' in p)) return null;
    const doc = this.need();
    const of = JSON.stringify(q);
    const ids = doc.asked?.of === of ? doc.asked.ids : q.q === 'schedule' ? search(doc.store, q.spec.filter) : colorTargets(doc.store);
    const left = (await this.book()).step(ids, split);
    doc.asked = left ? { of, ids } : undefined;
    return left;
  }

  private query(q: Exclude<Query, IdsQuery | MeasureQuery | MergeQuery | ExtrasQuery>): unknown {
    const doc = this.need();
    this.lastTransfer = undefined;
    switch (q.q) {
      case 'element': {
        const info = elementInfo(doc.store, q.id, undefined, doc.model);
        // 지도 변환이 있는 파일이면 배치 원점의 지도 좌표를 끝에 붙인다(34차 — 화면·측정·DXF는 모형 좌표 그대로)
        const map = mapConversion(doc.store, modelContext(doc.store));
        const at = map && doc.origin(q.id);
        if (at) info.sets.push(mapSet(doc.store, map, at));
        return info;
      }
      case 'search': {
        // 저장소 내부 배열을 넘겨 버리지 않게 복사본을 옮긴다
        const ids = search(doc.store, q.filter).slice();
        this.lastTransfer = ids;
        return ids;
      }
      case 'colorBy':
        return colorBy(doc.store, q.path);
      case 'schedule':
        return schedule(doc.store, q.spec);
      case 'guids':
        return Array.from(q.ids, (id) => doc.store.guid(id) ?? '');
      case 'byGuid': {
        const ids = Uint32Array.from(q.guids, (g) => doc.store.byGuid(g));
        this.lastTransfer = ids;
        return ids;
      }
      case 'raw': {
        const span = doc.store.rawSpan(q.id);
        return span ? latin1.decode(doc.bytes.subarray(span[0], span[1])) : '';
      }
      case 'members':
        return groupMembers(doc.store, q.id);
      case 'digest':
        if (!q.ids.length) doc.prints.clear();
        return digest(doc.store, q.ids, doc.geom, doc.prints);
      case 'shapes': {
        const made = shapeSamples(doc.store, q.ids, doc.geom);
        this.lastTransfer = made.points;
        return made;
      }
      case 'groups':
        return groupLists(doc.store);
      case 'ties':
        return ties(doc.store, q.ids);
      case 'meshes':
        return drawnShapes(doc.store, q.ids, doc.geom, q.shift);
      case 'mend':
        return mended(doc.store, q.id, doc.geom);
    }
  }

  private edit(req: number, run: (w: Writer) => ReturnType<Writer['apply']> | null): void {
    const doc = this.need();
    const summary = run(doc.writer);
    // 편집이 덧층으로 들어갔으니 모델 색인(속성·검색 캐시)을 버린다
    invalidateModel(doc.store);
    this.post({
      t: 'changed',
      req,
      summary: summary ?? { model: doc.model, label: '', elements: [], dirty: doc.writer.dirty, undo: undefined, redo: undefined },
    });
  }

  private async save(req: number, zip: boolean, touchHeader: boolean): Promise<void> {
    const doc = this.need();
    this.post({ t: 'progress', req, stage: 'save', fraction: 0 });
    const w = doc.writer;
    const edited = w.dirty;
    // 고친 채로 저장한 문서를 그대로 다시 저장해도 고친 문서다(머리 시각이 원본 것으로 돌아가지 않게)
    const { blob, report, rev } = await w.save({ zip, touchHeader: touchHeader && (edited || !w.overlay.empty) });
    this.post({ t: 'progress', req, stage: 'save', fraction: 1 });
    this.post({ t: 'saved', req, file: blob, report, rev, edited });
  }

  private close(): void {
    if (this.doc) resetGeometrySession(this.doc.store);
    this.doc = undefined;
  }

  private finishCancel(req: number): void {
    this.cancelled.delete(req);
    this.post({ t: 'error', req, code: 'cancelled', message: '취소했습니다.' });
  }

  private need(): Opened {
    if (!this.doc) throw Object.assign(new Error('열린 파일이 없습니다.'), { code: 'no-document' });
    return this.doc;
  }
}

const latin1 = new TextDecoder('latin1');

function pause(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

function safe<T>(f: () => T): T | null {
  try {
    return f();
  } catch {
    return null;
  }
}

function refOf(v: unknown): number {
  return v && typeof v === 'object' && 'id' in v && typeof (v as { id: unknown }).id === 'number' ? (v as { id: number }).id : 0;
}

/** 형상이 있을 제품을 보일 차례의 무리로: 큰 구조재 → 나머지 → 공간. 개구부는 뺀다 */
export function productTiers(store: IfcStore): number[][] {
  const first: number[] = [];
  const rest: number[] = [];
  const spaces: number[] = [];
  const skip = new Set<number>();
  for (const name of SKIP) for (const id of safe(() => store.idsOf(name, true)) ?? []) skip.add(id);
  const firstSet = new Set<number>();
  for (const name of FIRST) for (const id of safe(() => store.idsOf(name, true)) ?? []) firstSet.add(id);
  const spaceSet = new Set<number>(safe(() => store.idsOf('IFCSPACE', true)) ?? []);
  for (const id of safe(() => store.idsOf('IFCPRODUCT', true)) ?? []) {
    if (skip.has(id)) continue;
    const rep = store.attr(id, 'Representation');
    if (!rep || refOf(rep) === 0) continue;
    if (firstSet.has(id)) first.push(id);
    else if (spaceSet.has(id)) spaces.push(id);
    else rest.push(id);
  }
  return [first, rest, spaces];
}

/**
 * 형상이 원점에서 멀면 그만큼 옮긴다(1 m 단위로 반올림). anchor는 제품 형상의 한 점(m), 형상이 없으면 null.
 * 형상이 있는 제품을 고르게 골라 축마다 가운데 값을 쓴다(33차). 배치 상자의 가운데로 정하면 원점에 놓인 건물·대지나 동떨어진 요소 하나 때문에
 * 절반만 옮겨졌고(측량 좌표 177 km에서 화면 좌표가 16 mm씩 끊긴다), 형상의 점에 먼 좌표를 적은 파일은 옮겨지지 않았다
 */
export function sceneShift(store: IfcStore, anchor: (id: number) => [number, number, number] | null): [number, number, number] {
  const ids = Array.from(safe(() => store.idsOf('IFCPRODUCT', true)) ?? []).filter((id) => refOf(store.attr(id, 'Representation')));
  const at: [number, number, number][] = [];
  // 가운데를 잡는 데는 일부로 충분하다
  for (let i = 0, step = Math.max(1, ids.length / SHIFT_SAMPLE); i < ids.length; i += step) {
    const p = anchor(ids[Math.floor(i)]!);
    if (p?.every(Number.isFinite)) at.push(p);
  }
  if (!at.length) return [0, 0, 0];
  const c = [0, 1, 2].map((k) => at.map((p) => p[k]!).sort((a, b) => a - b)[at.length >> 1]!);
  if (Math.max(...c.map(Math.abs)) < SHIFT_LIMIT) return [0, 0, 0];
  return [Math.round(c[0]!), Math.round(c[1]!), Math.round(c[2]!)];
}

function transfersOf(v: ArrayBufferView | undefined): Transferable[] | undefined {
  return v && v.buffer instanceof ArrayBuffer ? [v.buffer] : undefined;
}

/**
 * 브라우저가 메모리를 잡지 못한 오류: V8 「Array buffer allocation failed」·「Map maximum size exceeded」·「Invalid string length」·
 * 「Invalid typed array length」, JavaScriptCore 「Out of memory」, Firefox InternalError 「allocation size overflow」. 호출 깊이 넘침과
 * 다른 RangeError(엔진 버그 글)는 빼고, 화면(client.ts)이 'memory'를 「브라우저 메모리가 모자랍니다.」로 알린다
 */
const OUT_OF_MEMORY = /alloc|out of memory|maximum size|invalid (?:string|(?:typed )?array) length/i;
/** 음수 길이(V8 `new Uint8Array(-1)` → 「Invalid typed array length: -1」)는 메모리와 상관없이 늘 나는 쓰레기 길이라 메모리가 아니다(SKP oom.ts와 같은 판단) */
const NEGATIVE_LENGTH = /invalid (?:typed )?array length: -\d/i;

function errorCode(e: unknown): string {
  if (e instanceof IfcOpenError) return e.code;
  const name = (e as { name?: unknown } | null)?.name;
  const message = errorMessage(e);
  if ((name === 'RangeError' || name === 'InternalError') && OUT_OF_MEMORY.test(message) && !NEGATIVE_LENGTH.test(message)) return 'memory';
  if (e && typeof e === 'object' && 'code' in e && typeof (e as { code: unknown }).code === 'string') return (e as { code: string }).code;
  return 'internal';
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
