/**
 * 화면 시험용 대역: 가짜 워커(보낸 메시지를 모으고 받은 것을 흉내 낸다), 작은 모형 색인(ModelIndexData), 요소 정보(ElementInfo).
 * 실제 워커·모델 모듈은 리드가 통합할 때 바꿔 낀다(contracts 꼴만 맞춘다).
 */
import { performance as real } from 'node:perf_hooks';
import type { ElementInfo, ModelIndexData } from '../../src/contracts';
import { TREE_HAS_GEOMETRY, TREE_SPACE, TREE_SPATIAL } from '../../src/contracts';
import type { WorkerLike } from '../../src/app/client';

export class FakeWorker implements WorkerLike {
  onmessage: ((ev: MessageEvent) => unknown) | null = null;
  onerror: ((ev: ErrorEvent) => unknown) | null = null;
  onmessageerror: ((ev: MessageEvent) => unknown) | null = null;
  readonly sent: { msg: { t: string; req?: number; [k: string]: unknown }; transfer?: Transferable[] }[] = [];
  terminated = false;

  postMessage(message: unknown, transfer?: Transferable[]): void {
    this.sent.push({ msg: message as { t: string }, transfer });
  }
  terminate(): void {
    this.terminated = true;
  }
  /** 워커 → 화면 메시지 */
  emit(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }
  /** 워커가 멈춤 */
  crash(message = 'boom'): void {
    this.onerror?.({ message, preventDefault() {} } as unknown as ErrorEvent);
  }
  last(t: string): { t: string; req?: number; [k: string]: unknown } | undefined {
    return [...this.sent].reverse().find((s) => s.msg.t === t)?.msg;
  }
}

/** 약속·시계 한 바퀴 기다리기(손님이 워커를 만든 뒤 보낸다) */
export const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
/** 기다리지 않고 이벤트 루프를 한 바퀴 돈다. Node는 0초 타이머도 1 ms 넘게 놀리므로, 약속(Promise)만 이어지는 일은 이것으로 본다(합치기 창 시험 3.5초 가운데 2초가 그렇게 노는 시간이었다) */
export const turn = (): Promise<void> => new Promise((r) => setImmediate(r));

/**
 * 조건이 참이 될 때까지 기다린다(30초가 넘으면 그 조건을 적어 실패). 20차: 전에는 짧은 틱을 정한 번수(5~500)만 기다려, 다른 작업으로 바쁜 기계에서
 * 압축·모듈 받기처럼 스레드 밖에서 끝나는 일이 그 번수 안에 끝나지 않으면 실패했다. 시계는 Date다(performance.now를 멈춘 시험에서도 쓴다)
 * 아무 일 없이 논 시간이 IDLE을 넘어도 그친다: 끝내 되지 않는 조건을 30초씩 기다리던 것이 고치는 사람의 시간만 썼다. 논 시간은 기계가 바빠도 늘지 않는다(tests/idle-wait.ts는 8초부터 어차피 실패시킨다)
 */
const IDLE = process.env.CI ? 8_000 : 4_000;
export async function until(ok: () => unknown, ms = 30_000): Promise<void> {
  // 곧 되는 조건이 대부분이라 처음 몇 바퀴는 놀지 않고 본다
  for (let i = 0; i < 8; i++) {
    if (ok()) return;
    await turn();
  }
  const from = real.eventLoopUtilization();
  for (const end = Date.now() + ms; !ok(); await tick()) if (Date.now() > end || real.eventLoopUtilization(from).idle > IDLE) throw new Error(`기다린 조건이 되지 않았다: ${String(ok)}`);
}

/**
 * 작은 모형: 프로젝트 → 대지 → 건물 → 1층(벽·문·실) / 2층(슬래브)
 * 마디 번호: 0 프로젝트, 1 대지, 2 건물, 3 1층, 4 벽, 5 문, 6 실(IfcSpace), 7 2층, 8 슬래브
 */
export function smallIndex(): ModelIndexData {
  const S = TREE_SPATIAL;
  const G = TREE_HAS_GEOMETRY;
  return {
    model: 1,
    schema: 'IFC4',
    name: 'small.ifc',
    application: 'Hand written',
    lengthUnit: { name: 'MILLIMETRE', toMetre: 0.001 },
    shift: [0, 0, 0],
    tree: {
      ids: Uint32Array.from([1, 2, 3, 4, 10, 11, 12, 5, 13]),
      parent: Int32Array.from([-1, 0, 1, 2, 3, 3, 3, 2, 7]),
      first: Int32Array.from([1, 2, 3, 4, -1, -1, -1, 8, -1]),
      next: Int32Array.from([-1, -1, -1, 7, 5, 6, -1, -1, -1]),
      cls: Uint16Array.from([1, 2, 3, 4, 5, 6, 7, 4, 8]),
      flags: Uint8Array.from([S, S, S, S, G, G, G | TREE_SPACE, S, G]),
      names: ['프로젝트', '대지', '건물', '1층', '벽-01', '', '거실', '2층', '슬래브'],
    },
    storeys: [
      { node: 3, id: 4, name: '1층', elevation: 0 },
      { node: 7, id: 5, name: '2층', elevation: 3 },
    ],
    types: [{ id: 20, cls: 9, name: '벽 형식 A', instances: Uint32Array.from([10]) }],
    classes: [
      { cls: 1, name: 'IfcProject', count: 1 },
      { cls: 2, name: 'IfcSite', count: 1 },
      { cls: 3, name: 'IfcBuilding', count: 1 },
      { cls: 4, name: 'IfcBuildingStorey', count: 2 },
      { cls: 5, name: 'IfcWall', count: 1 },
      { cls: 6, name: 'IfcDoor', count: 1 },
      { cls: 7, name: 'IfcSpace', count: 1 },
      { cls: 8, name: 'IfcSlab', count: 1 },
    ],
    layers: [],
    diagnostics: [
      { code: 'application', level: 'info', detail: 'Hand written' },
      { code: 'uncontained', level: 'warn', count: 2 },
      { code: 'mysteryCode', level: 'error', detail: 'x' },
    ],
  };
}

export function wallInfo(): ElementInfo {
  return {
    ref: { model: 1, id: 10 },
    guid: '2O2Fr$t4X7Zf8NOew3FLOH',
    cls: 'IfcWall',
    name: '벽-01',
    type: { id: 20, name: '벽 형식 A', cls: 'IfcWallType' },
    container: { id: 4, name: '1층' },
    sets: [
      {
        id: 10,
        name: '',
        kind: 'attributes',
        source: 'occurrence',
        sharedBy: 1,
        props: [
          { id: 10, name: 'Name', value: { k: 'text', v: '벽-01' }, entity: 'IFCWALL', editable: true },
          { id: 10, name: 'GlobalId', value: { k: 'text', v: '2O2Fr$t4X7Zf8NOew3FLOH' }, entity: 'IFCWALL', editable: false },
        ],
      },
      {
        id: 30,
        name: 'Pset_WallCommon',
        kind: 'pset',
        source: 'type',
        sharedBy: 3,
        props: [
          { id: 31, name: 'FireRating', value: { k: 'text', v: '1HR' }, entity: 'IFCPROPERTYSINGLEVALUE', valueType: 'IFCLABEL', editable: true },
          { id: 32, name: 'IsExternal', value: { k: 'bool', v: true }, entity: 'IFCPROPERTYSINGLEVALUE', valueType: 'IFCBOOLEAN', editable: true },
        ],
      },
      {
        id: 40,
        name: 'Qto_WallBaseQuantities',
        kind: 'qto',
        source: 'occurrence',
        sharedBy: 1,
        props: [{ id: 41, name: 'NetVolume', value: { k: 'num', v: 12.5, unit: 'm³' }, entity: 'IFCQUANTITYVOLUME', editable: false }],
      },
      {
        id: 50,
        name: '콘크리트 200',
        kind: 'material',
        source: 'occurrence',
        sharedBy: 1,
        props: [{ id: 51, name: '콘크리트', value: { k: 'num', v: 200, unit: 'mm' }, entity: 'IFCMATERIALLAYER', editable: false }],
      },
    ],
  };
}
