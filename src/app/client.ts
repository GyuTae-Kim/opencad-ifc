/**
 * 모델 워커 손님: 화면 → 모델 워커 메시지(ToModel)를 보내고, 워커 → 화면 메시지(FromModel)를 요청마다 약속(Promise)으로 돌려준다.
 *
 * - 요청 번호(req)마다 기다리는 곳을 둔다. progress는 그 요청의 진행 알림, result·changed·saved는 끝, error는 실패다.
 * - open은 index(모형 색인)를 중간 알림으로 받고 geometryDone으로 끝난다. 형상 묶음(GeometryBatch)은 형상 워커가 화면에 바로 보내고
 *   (FromGeom batch — 모델 워커가 대신 보내도 받는다), batch.model로 그 모형의 받는 곳에 넘긴다. geometryDone 뒤에 늦게 온 묶음도
 *   같은 모형을 닫거나 다시 열기 전까지 받는다(두 워커의 메시지 차례는 서로 보장되지 않는다).
 * - 취소: cancel 메시지를 보내고 기다리던 open을 곧 Cancelled로 끝낸다. 그 요청의 늦은 메시지와 그 모형의 묶음은 버린다.
 * - 워커가 멈추면(onerror·messageerror, req 0 error) 기다리던 요청을 모두 까닭(ModelError 'crash' 등 — 화면 글)으로 끝내고 워커를 버린다.
 *   그 워커가 쥔 문서도 없어졌으니 다음 열기 전의 질의·편집·저장은 새 워커(문서 없음 — 「열린 파일이 없습니다」)를 만들지 않고 같은 까닭으로 끝낸다.
 *   다음 열기가 워커를 새로 만든다.
 * - 워커 만들기는 바꿔 끼울 수 있다(시험은 가짜 워커, 앱은 workers.ts). 형상 워커 묶음이 있으면 MessageChannel을 하나씩 만들어
 *   한쪽 포트는 attachPool로 모델 워커에, 다른 쪽은 GeomPortMessage로 그 형상 워커에 준다.
 */
import type { ChangeSummary, EditCommand, ExpressId, Filter, GeometryBatch, ModelId, ModelIndexData, PropPath, Query, SaveReport, ScheduleSpec, ToModel } from '../contracts';
import type { ColorByResult, DrawnLayers, ElementInfo, ExtrasPart, LapSolid, Measuring, OverlapRows, PlanSymbols, ScheduleResult, ShapeOverlap, ShapeQuantity } from '../contracts';
import { uiText } from './screen';

/** 워커가 갖춰야 할 것(Worker의 일부 — 시험의 가짜 워커도 이 꼴) */
export interface WorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((ev: MessageEvent) => unknown) | null;
  onerror: ((ev: ErrorEvent) => unknown) | null;
  onmessageerror: ((ev: MessageEvent) => unknown) | null;
}

/**
 * 화면 → 형상 워커: 모델 워커와 이을 포트(contracts에 없는 메시지 — 리드 통합 때 contracts/protocol.ts로 옮길 것).
 * 형상 워커는 이 포트로 ToGeom을 받고 jobDone을 보내며, batch는 자기 postMessage로 화면에 보낸다
 */
export interface GeomPortMessage {
  t: 'port';
  port: MessagePort;
}

export interface ClientOptions {
  /** 모델 워커 만들기(앱: workers.ts createModelWorker) */
  createModelWorker: () => WorkerLike | Promise<WorkerLike>;
  /** 형상 워커 묶음 만들기(없거나 빈 배열이면 모델 워커가 형상까지 맡는다고 본다) */
  createGeomWorkers?: () => WorkerLike[] | Promise<WorkerLike[]>;
  /** MessageChannel 만들기(시험에서 바꿔 끼운다) */
  createChannel?: () => { port1: MessagePort; port2: MessagePort };
}

export type Stage = 'unpack' | 'index' | 'model' | 'geometry' | 'save';

/** 워커가 알린 실패(code는 워커의 오류 열쇠). 워커가 멈춘 것도 이것으로(code 'crash' 등 — 글은 화면 글, 엔진 글은 cause) */
export class ModelError extends Error {
  constructor(
    readonly code: string,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'ModelError';
  }
}

/** 사용자가 취소한 요청 */
export class Cancelled extends Error {
  constructor() {
    super('취소했습니다');
    this.name = 'Cancelled';
  }
}

/** 워커를 만들지 못함(파일이 아직 없음·넣은 페이지가 막음 등) */
export class WorkerUnavailable extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'WorkerUnavailable';
  }
}

/**
 * 열기 실패 알림 글(앱 시작 화면 알림과 IFC CSV 변환 쪽 결과 줄이 같은 글을 쓴다). 워커가 멈춘 것(메모리 부족 등)도 ModelError라 그 까닭을 보인다.
 * 워커 글(IfcOpenError·압축·스키마 — 한국어)은 틀 「파일을 열지 못했습니다: {0}」의 값이라 화면 번역층이 옮기지 않는다(값은 파일 글로 본다).
 * 그래서 여기서 글 전체를 화면 언어로 옮긴다: uiText는 틀 안의 워커 글도 사전으로 옮기고, 사전에 없는 값(ZIP 항목 이름 등)은 그대로 둔다
 */
export function openErrorText(e: unknown): string {
  return e instanceof WorkerUnavailable || e instanceof ModelError ? uiText(openErrorSource(e)) : openErrorSource(e);
}

/**
 * openErrorText의 한국어 원문(화면 언어로 옮기기 전). IFC CSV 변환 쪽 결과 줄은 이 원문을 쥐고 화면 언어를 바꿀 때마다 다시 옮긴다(convert/tool.ts) —
 * 16차: 전에는 옮긴 글을 쥐어, 한국어 화면에서 실패한 줄이 영어로 바꾼 뒤에도 「Couldn't open the file: IFC 파일이 아닙니다…」처럼 까닭이 한국어로 남았다
 */
export function openErrorSource(e: unknown): string {
  if (e instanceof WorkerUnavailable) return e.message;
  if (e instanceof ModelError) return `파일을 열지 못했습니다: ${e.message}`;
  return '파일을 열지 못했습니다. IFC 파일이 맞는지 확인해 주세요.';
}

/**
 * 고치기 실패 알림 — 워커의 편집 오류 글(src/ifc/write)까지 화면 언어로 옮긴다(틀 {n} 자리의 번호·갇힌 파일 값은 그대로).
 * 까닭을 먼저 옮긴 뒤 앞 글에 넣는다: 한 번에 옮기면 「{0}에 넣을 수 없는 수입니다: {1}」처럼 자리로 시작하는 까닭 틀이 앞 글까지 {0}로 잡았다
 */
export function editErrorText(e: unknown): string {
  return e instanceof ModelError ? uiText(`고치지 못했습니다: ${uiText(e.message)}`) : '고치지 못했습니다.';
}

/** 고치지 않고 건너뛴 까닭(contracts Skipped.code)의 글 */
const SKIP_WHY: Record<string, string> = {
  'prop.kind': '값의 종류가 다른 속성입니다(값 하나·열거·목록·범위 등)',
  'prop.choice': '고른 값이 그 속성의 고를 값 목록에 없습니다',
  'attr.missing': '이 속성이 없는 클래스입니다',
  'attr.required': '비울 수 없는 속성입니다',
};

/** 고른 것 가운데 일부만 고쳤다는 알림(36차): 고른 수, 고치지 않은 수, 까닭(여럿이면 까닭마다 수) */
export function skippedText(s: Pick<ChangeSummary, 'elements' | 'skipped'>): string {
  const list = s.skipped ?? [];
  const n = new Set(list.flatMap((x) => x.ids)).size;
  const why = list.map((x) => uiText(SKIP_WHY[x.code] ?? x.code) + (list.length > 1 ? ` (${x.ids.length})` : '')).join(' · ');
  return uiText(`고른 ${s.elements.length}개 가운데 ${n}개는 고치지 않았습니다: ${why}`);
}

/**
 * 속성 칸 실패 글: 해석 기능(워커)이 멈추거나(메모리 부족 등 — 손님이 'crash'로 끝냄) 메모리를 잡지 못해(워커가 'memory'로 알림) 못 읽었으면
 * 그 까닭을 editErrorText와 같은 꼴로 보인다. 그 밖의 실패(워커 안 오류)는 엔진 글을 속성 칸에 내지 않고 짧게 둔다
 */
export function propsErrorText(e: unknown): string {
  return e instanceof ModelError && (e.code === 'crash' || e.code === 'memory') ? uiText(`속성을 불러오지 못했습니다: ${uiText(e.message)}`) : '속성을 불러오지 못했습니다.';
}

/**
 * 워커가 메모리를 잡지 못했다고 알린 오류(session.ts 'memory' — 「Array buffer allocation failed」 등)의 화면 글. 엔진 글은 화면 언어가 아니라 cause에 둔다.
 * 6차: 전에는 열기 알림이 「파일을 열지 못했습니다: Array buffer allocation failed」처럼 엔진 글만 보였다(사용자 원칙 2026-11-02: 기기가 못 잡으면 메모리 부족으로 알린다)
 */
export const OUT_OF_MEMORY = '브라우저 메모리가 모자랍니다.';

/** 저장 실패 알림(IFC·공유용 HTML 저장) — editErrorText와 같은 꼴 */
export function saveErrorText(e: unknown): string {
  return e instanceof ModelError ? uiText(`저장하지 못했습니다: ${uiText(e.message)}`) : '저장하지 못했습니다.';
}

/** 오래 걸릴 수 있는 셈(형상에서 셈한 수량 — 53차)을 지켜보는 쪽 */
export interface Watch {
  progress?: (fraction: number) => void;
  /** 참이면 그만둔다 */
  stopped?: () => boolean;
}

export interface OpenHandlers {
  onProgress?: (stage: Stage, fraction: number) => void;
  onIndex?: (data: ModelIndexData) => void;
  onBatch?: (batch: GeometryBatch) => void;
}

export interface OpenResult {
  index: ModelIndexData | null;
  products: number;
  failed: number;
}

/** 만든 저장 파일: 보고, 파일에 든 편집 상태의 번호(rev), 앞서 연(또는 디스크에 쓴) 파일과 다른지(edited) */
export interface SavedFile {
  file: Blob;
  report: SaveReport;
  rev: number;
  edited: boolean;
}

interface Pending {
  kind: 'open' | 'query' | 'edit' | 'save';
  model?: ModelId;
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  progress?: (stage: Stage, fraction: number) => void;
  index?: ModelIndexData | null;
  onIndex?: (d: ModelIndexData) => void;
}

export class ModelClient {
  private worker: WorkerLike | null = null;
  private starting: Promise<WorkerLike> | null = null;
  private pool: WorkerLike[] = [];
  private seq = 0;
  private readonly pending = new Map<number, Pending>();
  /** 취소했거나 끝낸 요청(늦은 메시지를 버린다 — 오래된 것부터 잊는다) */
  private readonly dropped = new Set<number>();
  /** 모형별 형상 묶음 받는 곳 */
  private readonly sinks = new Map<ModelId, (b: GeometryBatch) => void>();
  private readonly changeListeners = new Set<(s: ChangeSummary) => void>();
  private readonly crashListeners = new Set<(e: Error) => void>();
  /** 멈춘 워커의 까닭(다음 열기 전까지 — 질의·편집·저장을 새 워커에 보내지 않고 이것으로 끝낸다) */
  private lost: Error | null = null;

  constructor(private readonly opts: ClientOptions) {}

  /** 기다리는 요청이 있는지 */
  get busy(): boolean {
    return this.pending.size > 0;
  }

  /** 기다리는 open 요청 번호(없으면 0) */
  get openReq(): number {
    for (const [req, p] of this.pending) if (p.kind === 'open') return req;
    return 0;
  }

  /** 워커를 미리 띄운다(첫 열기의 모듈 받기 시간을 줄인다). 못 만들면 조용히 — 열 때 다시 알린다 */
  warm(): void {
    this.ensure().catch(() => undefined);
  }

  /** 모형 열기. bytes는 워커로 넘어가(이전) 비워진다. 끝(geometryDone)에 풀린다 */
  open(model: ModelId, name: string, bytes: ArrayBuffer, opts: { geometry: boolean }, handlers: OpenHandlers = {}): { req: number; done: Promise<OpenResult> } {
    const req = ++this.seq;
    this.lost = null;
    if (handlers.onBatch) this.sinks.set(model, handlers.onBatch);
    else this.sinks.delete(model);
    const done = new Promise<OpenResult>((resolve, reject) => {
      this.pending.set(req, {
        kind: 'open',
        model,
        resolve: resolve as (v: unknown) => void,
        reject,
        progress: handlers.onProgress,
        index: null,
        onIndex: handlers.onIndex,
      });
    });
    this.send(req, { t: 'open', req, model, name, bytes, opts }, [bytes]);
    return { req, done };
  }

  query<T>(q: Query): Promise<T> {
    return this.request<T>('query', (req) => ({ t: 'query', req, q }));
  }
  element(id: ExpressId): Promise<ElementInfo> {
    return this.query<ElementInfo>({ q: 'element', id });
  }
  /** 조건에 맞는 요소 id(워커가 Uint32Array 또는 수 배열로 돌려준다고 본다) */
  async search(filter: Filter): Promise<Uint32Array> {
    const v = await this.query<Uint32Array | number[]>({ q: 'search', filter });
    return v instanceof Uint32Array ? v : Uint32Array.from(v ?? []);
  }
  colorBy(path: PropPath, watch?: Watch): Promise<ColorByResult> {
    return this.gauged<ColorByResult>({ q: 'colorBy', path }, watch);
  }
  schedule(spec: ScheduleSpec, watch?: Watch): Promise<ScheduleResult> {
    return this.gauged<ScheduleResult>({ q: 'schedule', spec }, watch);
  }
  /** 요소들의 형상에서 셈한 수량(53차)과 재질마다 나눈 몫(56차) */
  measure(ids: Uint32Array, watch?: Watch): Promise<ShapeQuantity[]> {
    return this.gauged<ShapeQuantity[]>({ q: 'measure', ids, split: true }, watch);
  }
  /** 요소끼리 겹친 곳의 부피(57차). 그만두면 워커가 하던 셈과 쥔 형상을 버리게 한다 */
  async overlap(ids: Uint32Array, watch?: Watch, lines?: OverlapRows): Promise<ShapeOverlap> {
    try {
      return await this.gauged<ShapeOverlap>({ q: 'overlap', ids, ...(lines ? { lines } : {}) }, watch);
    } catch (e) {
      if (e instanceof Cancelled) void this.query({ q: 'overlap', ids: new Uint32Array() }).catch(() => {});
      throw e;
    }
  }
  /** 겹친 부피를 여기서 셈할 형상들(62차 — 간섭 탭) */
  solids(ids: Uint32Array, watch?: Watch): Promise<LapSolid[]> {
    return this.gauged<LapSolid[]>({ q: 'solids', ids }, watch);
  }
  /** 도면에 나눠 그릴 켜의 자리(71차 — 층 평면·단면 DXF) */
  layers(ids: Uint32Array, watch?: Watch): Promise<(DrawnLayers | null)[]> {
    return this.gauged<(DrawnLayers | null)[]>({ q: 'layers', ids }, watch);
  }
  /** 형상을 셈해야 하는 질의: 워커가 잠깐씩 나눠 셈하고 진행을 답하면 다시 묻는다(사이사이 다른 질의가 끼어든다). 그만두면 Cancelled */
  private async gauged<T extends object>(q: Query, watch?: Watch): Promise<T> {
    for (;;) {
      const v = await this.query<T | Measuring>(q);
      if (!('measured' in v)) return v;
      if (watch?.stopped?.()) throw new Cancelled();
      watch?.progress?.(v.measured / v.of);
    }
  }
  guids(ids: Uint32Array): Promise<string[]> {
    return this.query<string[]>({ q: 'guids', ids });
  }
  /** GLB의 마디마다 더할 속성(61차) */
  extras(ids: Uint32Array): Promise<ExtrasPart> {
    return this.query<ExtrasPart>({ q: 'extras', ids });
  }
  async byGuid(guids: string[]): Promise<Uint32Array> {
    const v = await this.query<Uint32Array | number[]>({ q: 'byGuid', guids });
    return v instanceof Uint32Array ? v : Uint32Array.from(v ?? []);
  }
  raw(id: ExpressId): Promise<string> {
    return this.query<string>({ q: 'raw', id });
  }
  /** 층 평면 DXF의 덧그림 자료(20차 — 문 열림 · 절단 높이 위의 보·지붕) */
  planSymbols(ids: Uint32Array): Promise<PlanSymbols> {
    return this.query<PlanSymbols>({ q: 'planSymbols', ids });
  }

  /** 존·시스템·그룹에 든 요소들(37차) */
  members(id: ExpressId): Promise<ExpressId[]> {
    return this.query<ExpressId[]>({ q: 'members', id });
  }

  /** 편집 명령 하나(끝은 changed) */
  edit(cmd: EditCommand): Promise<ChangeSummary> {
    return this.request<ChangeSummary>('edit', (req) => ({ t: 'edit', req, cmd }));
  }
  undo(): Promise<ChangeSummary> {
    return this.request<ChangeSummary>('edit', (req) => ({ t: 'undo', req }));
  }
  redo(): Promise<ChangeSummary> {
    return this.request<ChangeSummary>('edit', (req) => ({ t: 'redo', req }));
  }

  /** 저장할 파일 만들기(끝은 saved — 파일과 보고). 디스크에 쓴 뒤 markSaved를 불러야 저장한 것이 된다 */
  save(opts: { zip: boolean; touchHeader: boolean }, onProgress?: (stage: Stage, fraction: number) => void): Promise<SavedFile> {
    return this.request<SavedFile>('save', (req) => ({ t: 'save', req, opts }), onProgress);
  }
  /** save가 준 번호(rev)의 파일을 디스크에 썼다. 그 뒤에도 고친 내용이 남았는지를 준다 */
  markSaved(rev: number): Promise<boolean> {
    return this.request<boolean>('query', (req) => ({ t: 'markSaved', req, rev }));
  }

  /**
   * 요청 취소(req가 없으면 기다리는 open). 워커에 cancel을 보내고 그 요청을 곧 Cancelled로 끝낸다.
   * open을 취소하면 그 모형의 형상 묶음도 더 받지 않는다
   */
  cancel(req = this.openReq): void {
    const p = this.pending.get(req);
    if (!p) return;
    this.pending.delete(req);
    this.drop(req);
    if (p.kind === 'open' && p.model !== undefined) this.sinks.delete(p.model);
    try {
      this.worker?.postMessage({ t: 'cancel', req } satisfies ToModel);
    } catch {
      /* 워커가 이미 없음 */
    }
    p.reject(new Cancelled());
  }

  /** 지금 모형을 닫는다(워커는 남긴다 — 다음 열기에 쓴다) */
  close(model?: ModelId): void {
    if (model === undefined) this.sinks.clear();
    else this.sinks.delete(model);
    for (const [req, p] of [...this.pending]) if (p.kind === 'open') this.cancel(req);
    try {
      this.worker?.postMessage({ t: 'close' } satisfies ToModel);
    } catch {
      /* 워커가 이미 없음 */
    }
  }

  /** 요청하지 않은 변경 알림(다른 길로 바뀐 편집 등 — req가 기다리는 것이 아닐 때) */
  onChanged(cb: (s: ChangeSummary) => void): () => void {
    this.changeListeners.add(cb);
    return () => this.changeListeners.delete(cb);
  }

  /** 워커가 멈췄을 때(기다리던 요청이 없어도 알린다 — 화면이 문서·편집을 잃었음을 알리게) */
  onCrash(cb: (e: Error) => void): () => void {
    this.crashListeners.add(cb);
    return () => this.crashListeners.delete(cb);
  }

  dispose(): void {
    this.failAll(new Cancelled());
    this.sinks.clear();
    this.teardown();
  }

  private request<T>(kind: Pending['kind'], make: (req: number) => ToModel, progress?: (stage: Stage, fraction: number) => void): Promise<T> {
    if (this.lost) return Promise.reject(this.lost);
    const req = ++this.seq;
    const p = new Promise<T>((resolve, reject) => {
      this.pending.set(req, { kind, resolve: resolve as (v: unknown) => void, reject, progress });
    });
    this.send(req, make(req));
    return p;
  }

  private send(req: number, msg: ToModel, transfer?: Transferable[]): void {
    this.ensure().then(
      (w) => {
        if (!this.pending.has(req)) return;
        try {
          w.postMessage(msg, transfer);
        } catch (e) {
          this.settle(req, (p) => p.reject(e instanceof Error ? e : new Error(String(e))));
        }
      },
      (e: unknown) => this.settle(req, (p) => p.reject(e instanceof Error ? e : new WorkerUnavailable(String(e)))),
    );
  }

  private settle(req: number, fn: (p: Pending) => void): void {
    const p = this.pending.get(req);
    if (!p) return;
    this.pending.delete(req);
    this.drop(req);
    fn(p);
  }

  private drop(req: number): void {
    this.dropped.add(req);
    // 오래된 번호는 잊는다(번호는 늘 커지므로 앞의 것부터)
    if (this.dropped.size > 256) for (const r of this.dropped) if (this.dropped.delete(r) && this.dropped.size <= 128) break;
  }

  private ensure(): Promise<WorkerLike> {
    // 시작 중(형상 워커 묶음을 잇는 중 포함)이면 그 약속을 — attachPool보다 먼저 요청을 보내지 않게
    if (this.starting) return this.starting;
    if (this.worker) return Promise.resolve(this.worker);
    let start: Promise<WorkerLike> | null = null;
    start = (async () => {
      let w: WorkerLike;
      try {
        w = await this.opts.createModelWorker();
      } catch (e) {
        throw e instanceof WorkerUnavailable ? e : new WorkerUnavailable('이 페이지에서는 파일 해석 기능을 시작하지 못했습니다.', { cause: e });
      }
      // 워커를 받는 사이 손님을 버렸으면(겹치던 파일을 걷음 — 42차) 늦게 온 워커도 끝낸다
      if (this.starting !== start) {
        w.terminate();
        throw new Cancelled();
      }
      this.wire(w);
      this.worker = w;
      await this.attachPool(w);
      return w;
    })();
    this.starting = start;
    start.then(
      () => {
        if (this.starting === start) this.starting = null;
      },
      () => {
        if (this.starting === start) this.starting = null;
      },
    );
    return start;
  }

  /** 형상 워커 묶음을 만들어 모델 워커와 잇는다(없으면 건너뛴다 — 모델 워커가 형상까지 맡는다) */
  private async attachPool(model: WorkerLike): Promise<void> {
    if (!this.opts.createGeomWorkers) return;
    let workers: WorkerLike[] = [];
    try {
      workers = await this.opts.createGeomWorkers();
    } catch {
      return;
    }
    if (!workers.length) return;
    const channel = this.opts.createChannel ?? (() => new MessageChannel());
    const ports: MessagePort[] = [];
    for (const g of workers) {
      const ch = channel();
      g.onmessage = (ev) => this.onGeom(ev.data);
      g.onerror = (ev) => {
        ev.preventDefault?.();
      };
      g.onmessageerror = null;
      g.postMessage({ t: 'port', port: ch.port2 } satisfies GeomPortMessage, [ch.port2]);
      ports.push(ch.port1);
    }
    this.pool = workers;
    model.postMessage({ t: 'attachPool', ports } satisfies ToModel, ports);
  }

  private wire(w: WorkerLike): void {
    const broken = (e: Error): void => {
      if (this.worker !== w) return;
      this.lost = e;
      this.failAll(e);
      this.teardown();
      for (const cb of [...this.crashListeners]) cb(e);
    };
    w.onmessage = (ev) => {
      const m = ev.data as { t?: string; req?: number };
      if (!m || typeof m !== 'object') return;
      if (m.t === 'batch') return this.onGeom(m);
      // 알림 글은 화면 글로(열기·고치기·저장 알림이 그대로 보인다). 워커·엔진 글(「Uncaught RangeError: …」)은 화면 언어가 아니라 cause에 둔다
      if (m.t === 'error' && !m.req) return broken(new ModelError((m as { code?: string }).code ?? 'worker', '해석 기능이 멈췄습니다.', { cause: (m as { message?: string }).message }));
      this.onModel(m as never);
    };
    w.onerror = (ev) => {
      ev.preventDefault?.();
      broken(new ModelError('crash', '해석 기능이 멈췄습니다(메모리가 모자랄 수 있습니다).', ev.message ? { cause: ev.message } : undefined));
    };
    w.onmessageerror = () => broken(new ModelError('crash', '해석 결과를 받지 못했습니다(메모리가 모자랄 수 있습니다).'));
  }

  private onGeom(m: unknown): void {
    const msg = m as { t?: string; batch?: GeometryBatch };
    if (msg?.t !== 'batch' || !msg.batch) return;
    this.sinks.get(msg.batch.model)?.(msg.batch);
  }

  private onModel(m: import('../contracts').FromModel): void {
    if (m.t === 'changed' && !this.pending.has(m.req)) {
      if (!this.dropped.has(m.req)) for (const cb of [...this.changeListeners]) cb(m.summary);
      return;
    }
    const p = this.pending.get(m.req);
    if (!p) return;
    switch (m.t) {
      case 'progress':
        p.progress?.(m.stage, m.fraction);
        return;
      case 'index':
        p.index = m.data;
        p.onIndex?.(m.data);
        return;
      case 'geometryDone':
        this.settle(m.req, (q) => q.resolve({ index: q.index ?? null, products: m.products, failed: m.failed } satisfies OpenResult));
        return;
      case 'result':
        // open이 형상 없이 끝날 때 result로 끝내도 받는다
        this.settle(m.req, (q) => q.resolve(q.kind === 'open' ? ({ index: q.index ?? null, products: 0, failed: 0 } satisfies OpenResult) : m.value));
        return;
      case 'changed':
        this.settle(m.req, (q) => q.resolve(m.summary));
        for (const cb of [...this.changeListeners]) cb(m.summary);
        return;
      case 'saved':
        this.settle(m.req, (q) => q.resolve({ file: m.file, report: m.report, rev: m.rev, edited: m.edited } satisfies SavedFile));
        return;
      case 'error':
        this.settle(m.req, (q) =>
          q.reject(m.code === 'cancelled' ? new Cancelled() : m.code === 'memory' ? new ModelError('memory', OUT_OF_MEMORY, { cause: m.message }) : new ModelError(m.code, m.message)),
        );
        return;
    }
  }

  private failAll(e: Error): void {
    const all = [...this.pending];
    this.pending.clear();
    for (const [req, p] of all) {
      this.drop(req);
      p.reject(e);
    }
  }

  private teardown(): void {
    const w = this.worker;
    this.worker = null;
    this.starting = null;
    for (const g of this.pool) {
      try {
        g.terminate();
      } catch {
        /* 이미 끝남 */
      }
    }
    this.pool = [];
    try {
      w?.terminate();
    } catch {
      /* 이미 끝남 */
    }
  }
}
