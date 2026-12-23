/**
 * 형상의 시간 한도를 넉넉히(49차). 앱은 제품 하나에 50 ms까지만 쓰고 넘으면 구멍을 덜 뚫은 채 넘어간다. 시험 기계가 바쁘면 구멍이 하나뿐인 벽도 넘겨, 구멍을 지나는 관이 벽을 뚫은 것으로 나온다.
 * 구멍 난 벽을 재는 시험이 쓴다. 한도에 걸렸을 때의 일은 tests/ifc/geom/booleans.test.ts가 본다.
 *
 *   vi.mock('../../src/ifc/geom/jobs', async (load) => (await import('./roomy')).roomy(await load()));
 */
type Jobs = typeof import('../../src/ifc/geom/jobs');
export const roomy = (jobs: Jobs): Jobs => ({ ...jobs, buildProducts: (store, list, opts) => jobs.buildProducts(store, list, { ...opts, budgetMs: 1e6 }) });
