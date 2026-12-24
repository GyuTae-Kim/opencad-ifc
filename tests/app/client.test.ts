import { describe, expect, it, vi } from 'vitest';
import { Cancelled, ModelClient, ModelError, WorkerUnavailable, type WorkerLike } from '../../src/app/client';
import type { GeometryBatch } from '../../src/contracts';
import { FakeWorker, smallIndex, tick } from './fakes';

function setup(helpers?: () => number) {
  const workers: FakeWorker[] = [];
  const client = new ModelClient({
    createModelWorker: () => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    },
    helpers,
  });
  return { client, workers, w: () => workers[workers.length - 1]! };
}

const batch = (model: number, seq: number): GeometryBatch => ({ model, seq, meshes: [], products: [], warnings: [] });

describe('ModelClient', () => {
  it('opens a model: transfers bytes, reports progress, index and batches, resolves on geometryDone', async () => {
    const { client, w } = setup();
    const onProgress = vi.fn();
    const onIndex = vi.fn();
    const onBatch = vi.fn();
    const bytes = new ArrayBuffer(8);
    const { req, done } = client.open(1, 'a.ifc', bytes, { geometry: true }, { onProgress, onIndex, onBatch });
    await tick();
    const sent = w().sent[0]!;
    expect(sent.msg).toMatchObject({ t: 'open', req, model: 1, name: 'a.ifc', opts: { geometry: true } });
    expect(sent.transfer).toEqual([bytes]);
    expect(client.busy).toBe(true);
    expect(client.openReq).toBe(req);
    w().emit({ t: 'progress', req, stage: 'index', fraction: 0.5 });
    const index = smallIndex();
    w().emit({ t: 'index', req, data: index });
    w().emit({ t: 'batch', batch: batch(1, 0) });
    w().emit({ t: 'batch', batch: batch(2, 0) }); // 다른 모형 — 버린다
    w().emit({ t: 'geometryDone', req, products: 4, failed: 1 });
    await expect(done).resolves.toEqual({ index, products: 4, failed: 1 });
    expect(onProgress).toHaveBeenCalledWith('index', 0.5);
    expect(onIndex).toHaveBeenCalledWith(index);
    expect(onBatch).toHaveBeenCalledTimes(1);
    // geometryDone 뒤 늦게 온 같은 모형 묶음도 받는다
    w().emit({ t: 'batch', batch: batch(1, 1) });
    expect(onBatch).toHaveBeenCalledTimes(2);
    expect(client.busy).toBe(false);
  });

  it('resolves queries with their result and turns arrays into Uint32Array for search', async () => {
    const { client, w } = setup();
    const p = client.element(10);
    await tick();
    const q = w().last('query')!;
    expect(q).toMatchObject({ q: { q: 'element', id: 10 } });
    w().emit({ t: 'result', req: q.req, value: { guid: 'x' } });
    await expect(p).resolves.toEqual({ guid: 'x' });
    const s = client.search({ k: 'attr', name: 'Name', op: '~', value: '벽' });
    await tick();
    w().emit({ t: 'result', req: w().last('query')!.req, value: [10, 11] });
    const ids = await s;
    expect(ids).toBeInstanceOf(Uint32Array);
    expect([...ids]).toEqual([10, 11]);
  });

  it('rejects with ModelError carrying the worker code', async () => {
    const { client, w } = setup();
    const p = client.raw(99);
    await tick();
    w().emit({ t: 'error', req: w().last('query')!.req, code: 'notFound', message: '#99 없음' });
    const e = await p.catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ModelError);
    expect((e as ModelError).code).toBe('notFound');
  });

  it('cancels an open: posts cancel, rejects at once and drops later messages and batches', async () => {
    const { client, w } = setup();
    const onProgress = vi.fn();
    const onBatch = vi.fn();
    const { req, done } = client.open(1, 'a.ifc', new ArrayBuffer(4), { geometry: true }, { onProgress, onBatch });
    await tick();
    client.cancel();
    await expect(done).rejects.toBeInstanceOf(Cancelled);
    expect(w().last('cancel')).toEqual({ t: 'cancel', req });
    w().emit({ t: 'progress', req, stage: 'geometry', fraction: 0.9 });
    w().emit({ t: 'batch', batch: batch(1, 3) });
    w().emit({ t: 'geometryDone', req, products: 1, failed: 0 });
    expect(onProgress).not.toHaveBeenCalled();
    expect(onBatch).not.toHaveBeenCalled();
    expect(client.busy).toBe(false);
  });

  it('cancels before the worker exists without posting the open', async () => {
    let make: (w: WorkerLike) => void = () => undefined;
    const w = new FakeWorker();
    const client = new ModelClient({ createModelWorker: () => new Promise<WorkerLike>((r) => (make = r)) });
    const { done } = client.open(1, 'a.ifc', new ArrayBuffer(4), { geometry: false });
    client.cancel();
    await expect(done).rejects.toBeInstanceOf(Cancelled);
    make(w);
    await tick();
    expect(w.sent.filter((s) => s.msg.t === 'open')).toHaveLength(0);
  });

  it('terminates a worker that arrives after dispose (an overlaid file removed while it starts, 42차)', async () => {
    let make!: (w: FakeWorker) => void;
    const client = new ModelClient({ createModelWorker: () => new Promise<FakeWorker>((r) => (make = r)) });
    const { done } = client.open(1, 'a.ifc', new ArrayBuffer(4), { geometry: false });
    client.dispose();
    await expect(done).rejects.toBeInstanceOf(Cancelled);
    const w = new FakeWorker();
    make(w);
    await tick();
    expect([w.terminated, w.sent]).toEqual([true, []]);
  });

  it('fails every pending request when the worker crashes, refuses requests until the next open and starts a new worker for it', async () => {
    const { client, workers, w } = setup();
    const crashed = vi.fn();
    client.onCrash(crashed);
    const a = client.element(1);
    const b = client.save({ zip: false, touchHeader: false });
    await tick();
    const first = w();
    first.crash('out of memory');
    // 화면 글(까닭)로 끝낸다 — 열기·고치기·저장 알림이 그 글을 그대로 보인다. 엔진 글은 cause에
    await expect(a).rejects.toMatchObject({ name: 'ModelError', code: 'crash', message: '해석 기능이 멈췄습니다(메모리가 모자랄 수 있습니다).', cause: 'out of memory' });
    await expect(b).rejects.toThrow('해석 기능이 멈췄습니다(메모리가 모자랄 수 있습니다).');
    expect(first.terminated).toBe(true);
    expect(crashed).toHaveBeenCalledTimes(1);
    // 멈춘 워커가 쥔 문서는 없어졌다: 다음 열기 전의 질의·편집은 문서 없는 새 워커를 만들지 않고 같은 까닭으로 끝난다
    await expect(client.element(2)).rejects.toThrow('해석 기능이 멈췄습니다(메모리가 모자랄 수 있습니다).');
    await expect(client.edit({ c: 'setAttr', targets: [10], attr: 'Name', value: 'x' })).rejects.toMatchObject({ code: 'crash' });
    await tick();
    expect(workers).toHaveLength(1);
    const { req, done } = client.open(2, 'b.ifc', new ArrayBuffer(4), { geometry: false });
    await tick();
    expect(workers).toHaveLength(2);
    expect(w().last('open')).toMatchObject({ req, model: 2, name: 'b.ifc' });
    w().emit({ t: 'result', req, value: null });
    await done;
    const c = client.element(3);
    await tick();
    w().emit({ t: 'result', req: w().last('query')!.req, value: 3 });
    await expect(c).resolves.toBe(3);
  });

  it('treats a req-0 error and a message error as a worker crash with a screen text', async () => {
    const { client, w } = setup();
    const a = client.element(1);
    await tick();
    w().emit({ t: 'error', req: 0, code: 'fatal', message: 'dead' });
    await expect(a).rejects.toBeInstanceOf(ModelError);
    await expect(a).rejects.toMatchObject({ code: 'fatal', message: '해석 기능이 멈췄습니다.', cause: 'dead' });
    expect(w().terminated).toBe(true);
    const { done } = client.open(2, 'b.ifc', new ArrayBuffer(4), { geometry: false });
    await tick();
    w().onmessageerror?.({} as MessageEvent);
    await expect(done).rejects.toMatchObject({ code: 'crash', message: '해석 결과를 받지 못했습니다(메모리가 모자랄 수 있습니다).' });
  });

  it('resolves edits and undo with the change summary and tells listeners about unsolicited changes', async () => {
    const { client, w } = setup();
    const heard = vi.fn();
    client.onChanged(heard);
    const p = client.edit({ c: 'setAttr', targets: [10], attr: 'Name', value: '벽-02' });
    await tick();
    const e = w().last('edit')!;
    expect(e.cmd).toEqual({ c: 'setAttr', targets: [10], attr: 'Name', value: '벽-02' });
    const summary = { model: 1, label: '이름 바꾸기', elements: [10], dirty: true, undo: '이름 바꾸기' };
    w().emit({ t: 'changed', req: e.req, summary });
    await expect(p).resolves.toEqual(summary);
    const u = client.undo();
    await tick();
    expect(w().last('undo')).toMatchObject({ t: 'undo' });
    w().emit({ t: 'changed', req: w().last('undo')!.req, summary: { ...summary, dirty: false } });
    await expect(u).resolves.toMatchObject({ dirty: false });
    w().emit({ t: 'changed', req: 9999, summary: { ...summary, label: '다른 길' } });
    expect(heard).toHaveBeenLastCalledWith(expect.objectContaining({ label: '다른 길' }));
  });

  it('saves with progress and returns the file and report', async () => {
    const { client, w } = setup();
    const onProgress = vi.fn();
    const p = client.save({ zip: true, touchHeader: true }, onProgress);
    await tick();
    const s = w().last('save')!;
    expect(s.opts).toEqual({ zip: true, touchHeader: true });
    w().emit({ t: 'progress', req: s.req, stage: 'save', fraction: 0.3 });
    const file = new Blob(['ISO-10303-21;']);
    const report = { bytes: 13, created: 0, modified: 1, deleted: 0, problems: [], ms: 5 };
    w().emit({ t: 'saved', req: s.req, file, report, rev: 4, edited: true });
    await expect(p).resolves.toEqual({ file, report, rev: 4, edited: true });
    expect(onProgress).toHaveBeenCalledWith('save', 0.3);
    // 디스크에 쓴 뒤 그 번호를 알리고, 그 뒤에도 고친 내용이 남았는지를 받는다(24차)
    const left = client.markSaved(4);
    await tick();
    expect(w().last('markSaved')).toMatchObject({ rev: 4 });
    w().emit({ t: 'result', req: w().last('markSaved')!.req, value: true });
    await expect(left).resolves.toBe(true);
  });

  // 74차: 큰 파일의 형상을 나눠 만들 도우미의 수는 여는 때마다 기기를 보고 준다. 띄우고 거두는 것은 모델 워커가 한다
  it('tells the model worker how many helpers an open may use, and hands back the settled product order', async () => {
    let most = 3;
    const { client, w } = setup(() => most);
    const { req, done } = client.open(7, 'b.ifc', new ArrayBuffer(4), { geometry: true });
    await tick();
    expect(w().last('open')!.opts).toEqual({ geometry: true, helpers: 3 });
    const order = Uint32Array.from([5, 4]);
    w().emit({ t: 'geometryDone', req, products: 2, failed: 0, order });
    expect((await done).order).toBe(order);
    // 형상 없이 여는 것(비교·변환)과 도우미를 쓰지 않는 기기에는 적지 않는다
    void client.open(8, 'c.ifc', new ArrayBuffer(4), { geometry: false }).done.catch(() => undefined);
    await tick();
    expect(w().last('open')!.opts).toEqual({ geometry: false });
    most = 0;
    void client.open(9, 'd.ifc', new ArrayBuffer(4), { geometry: true }).done.catch(() => undefined);
    await tick();
    expect(w().last('open')!.opts).toEqual({ geometry: true });
    client.dispose();
  });

  it('reports a missing worker as WorkerUnavailable', async () => {
    const client = new ModelClient({
      createModelWorker: () => {
        throw new Error('no file');
      },
    });
    await expect(client.element(1)).rejects.toBeInstanceOf(WorkerUnavailable);
  });

  it('close cancels the open request and posts close', async () => {
    const { client, w } = setup();
    const { done } = client.open(1, 'a.ifc', new ArrayBuffer(4), { geometry: true });
    await tick();
    client.close();
    await expect(done).rejects.toBeInstanceOf(Cancelled);
    expect(w().last('close')).toEqual({ t: 'close' });
  });
});
