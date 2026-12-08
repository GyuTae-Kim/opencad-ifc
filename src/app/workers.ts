/**
 * 실제 워커 만들기(앱이 ModelClient에 넘긴다).
 *
 * 워커 파일(src/worker/model.worker.ts·geom.worker.ts)은 리드가 나중에 쓴다. 지금 없어도 빌드가 깨지지 않게
 * import.meta.glob('?worker')로 찾는다 — 파일이 없으면 빈 표라 빌드는 지나가고, 열 때 WorkerUnavailable로 알린다.
 * 파일이 생기면 Vite가 같은 설정(worker.format 'es')으로 워커 조각을 묶는다. 통합 뒤에는
 * new Worker(new URL('../worker/model.worker.ts', import.meta.url), { type: 'module' }) 꼴로 바꿔도 같다.
 */
import { WorkerUnavailable, type WorkerLike } from './client';

type WorkerCtor = new (opts?: { name?: string }) => Worker;
const found = import.meta.glob<{ default: WorkerCtor }>('../worker/*.worker.ts', { query: '?worker' });

const MODEL = '../worker/model.worker.ts';
const GEOM = '../worker/geom.worker.ts';

/** 모델 워커가 있는지(시작 화면이 「아직 준비 중」을 알릴 때) */
export function hasModelWorker(): boolean {
  return MODEL in found;
}

export async function createModelWorker(): Promise<WorkerLike> {
  const load = found[MODEL];
  if (!load) throw new WorkerUnavailable('파일 해석 기능이 아직 이 판에 없습니다.');
  const { default: W } = await load();
  return new W({ name: 'opencad-ifc-model' }) as unknown as WorkerLike;
}

/** 형상 워커 수: 코어 수 − 2(화면·모델 워커 몫), 1~4 */
export function geomWorkerCount(cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4): number {
  return Math.max(1, Math.min(4, cores - 2));
}

/** 형상 워커 묶음(파일이 없으면 빈 배열 — 모델 워커가 형상까지 맡는다고 본다) */
export async function createGeomWorkers(): Promise<WorkerLike[]> {
  const load = found[GEOM];
  if (!load) return [];
  const { default: W } = await load();
  return Array.from({ length: geomWorkerCount() }, (_, i) => new W({ name: `opencad-ifc-geom-${i + 1}` }) as unknown as WorkerLike);
}
