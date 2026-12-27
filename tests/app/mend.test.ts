// @vitest-environment jsdom
/**
 * 시간 한도에 걸린 요소를 다 연 뒤에 마저 만들기(113차 — src/app/mend.ts). 시계는 볼 때마다 가게 해, 한도에 걸리는지가 컴퓨터의 빠르기와 상관없다.
 * 부피의 답은 개구부를 넣고 빼기로 따로 셈한 것이다(touching.ts)
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { ModelClient } from '../../src/app/client';
import { lateText, mend, settled } from '../../src/app/mend';
import { SceneBuilder } from '../../src/app/scene';
import { meshVolume } from '../../src/kernel/analysis';
import { ifc } from '../ifc/geom/fakeStore';
import { BASE, product, run } from '../ifc/geom/helpers';
import { type Hole, rect, volumeLeft, type Wall, wallText } from '../ifc/geom/touching';
import { until } from './fakes';
import { asViewer, client as worked, Seen3d } from './house';
import { LocalWorker } from './localworker';
import { opened } from './modelcheck';

/** 시계를 볼 때마다 step ms가 간다 */
const clock = (step: number): void => {
  let t = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => (t += step));
};
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

/** 두께의 반만 판 네모 홈 n개 */
const wall = (n: number): Wall => ({ long: 6000, thick: 300, high: 3000, holes: Array.from({ length: n }, (_, i): Hole => ({ ring: rect(200 + (i % 9) * 600, 500 + (i % 9) * 600, 300 + Math.floor(i / 9) * 800, 700 + Math.floor(i / 9) * 800), y: [-50, 150] })) });
const file = (n: number): string => ifc('IFC4', BASE + wallText(wall(n), { unit: 1, turn: 0, at: [0, 0, 0], through: false, loose: false }));
const volume = (b: SceneBuilder): number => b.meshes.reduce((s, m) => s + meshVolume(m.positions, m.indices!), 0);

describe('시간 한도에 걸린 요소를 마저 만들기', () => {
  it('여는 동안 덜 뚫린 벽이 다 연 뒤에 모두 뚫리고 알림이 사라진다', async () => {
    clock(5);
    const { c, b } = await opened(file(14));
    expect([[...b.late], b.warnings.map((w) => w.code), b.products.get(100)!.status]).toEqual([[100], ['time-budget'], 'partial']);
    expect(volume(b)).toBeGreaterThan(volumeLeft(wall(14)) + 0.01);
    expect(lateText(b)).toContain('1개');
    const seen: unknown[] = [];
    const [n] = await Promise.all([mend(c, b, { stopped: () => false, show: (fresh, gone, done, of) => seen.push([fresh.map((m) => m.id), gone, done, of]) }), settled(b)]);
    expect([n, seen]).toEqual([1, [[['1:100'], [], 1, 1]]]);
    expect([b.late.size, b.warnings, b.products.get(100)!.status, b.meshes.length, b.meshes[0]!.closed]).toEqual([0, [], 'ok', 1, true]);
    expect(volume(b)).toBeCloseTo(volumeLeft(wall(14)), 5);
    c.dispose();
  });

  it('더 긴 시간에도 못 만든 것은 덜 만든 채 알림을 남기고, 그만두면 바꾸지 않는다', async () => {
    clock(40);
    const { c, b } = await opened(file(14));
    const before = b.meshes[0];
    expect(await mend(c, b, { stopped: () => true })).toBe(0);
    expect([b.meshes[0] === before, b.late.size]).toEqual([true, 1]);
    const other = new SceneBuilder(1);
    other.add(await c.query({ q: 'meshes', ids: Uint32Array.of(100), shift: [0, 0, 0] }));
    expect(await mend(c, other, { stopped: () => false })).toBe(1);
    expect([other.late.size, other.warnings.map((w) => w.code), other.products.get(100)!.status]).toEqual([0, ['time-budget'], 'partial']);
    c.dispose();
  });

  it('덜 만든 형식을 말없이 함께 쓴 요소도 찾고, 바꾼 요소는 제자리에 놓인다', () => {
    const box = (id: number, x: number, w: number): string => `#${id}=IFCEXTRUDEDAREASOLID(#${id + 1},#${id + 2},#2,${w}.);
#${id + 1}=IFCRECTANGLEPROFILEDEF(.AREA.,$,#9,${w}.,${w}.);
#${id + 2}=IFCAXIS2PLACEMENT3D(#${id + 3},$,$);
#${id + 3}=IFCCARTESIANPOINT((${x}.,0.,0.));`;
    const holes = [0, 1, 2, 3, 4, 5].map((k) => box(300 + k * 10, k * 3 - 8, 1));
    const cut = holes.map((_, k) => `#${400 + k}=IFCBOOLEANRESULT(.DIFFERENCE.,#${k ? 399 + k : 200},#${300 + k * 10});`).join('\n');
    const shared = `${box(200, 0, 20)}\n${holes.join('\n')}\n${cut}\n#500=IFCREPRESENTATIONMAP(#4,#501);\n#501=IFCSHAPEREPRESENTATION(#6,'Body','CSG',(#405));\n#502=IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,#1,$,$);`;
    const all = [100, 110, 120].map((id) => product(`#${id + 5}=IFCMAPPEDITEM(#500,#502);`, `#${id + 5}`, { id, repType: 'MappedRepresentation' })).join('\n');
    clock(4);
    const few = run(shared + all, 'IFC4', { budgetMs: 20 }, [100, 110, 120]).batch;
    const b = new SceneBuilder(0);
    b.add(few);
    // 경고는 형식을 처음 만든 요소에만 난다
    expect(new Set(few.warnings.map((w) => `${w.id} ${w.code}`))).toEqual(new Set(['100 time-budget']));
    expect([...b.late]).toEqual([100, 110, 120]);
    const full = run(shared + all, 'IFC4', { budgetMs: 1e6 }, [110]).batch;
    const { fresh, gone } = b.swap(full);
    expect([fresh.map((m) => m.id), gone, b.meshes.map((m) => m.id)]).toEqual([['0:110'], [], ['0:100', '0:110', '0:120']]);
    const [x, y] = [b.meshes[0]!, b.meshes[1]!].map((m) => meshVolume(m.positions, m.indices!));
    expect(x! - y!).toBeGreaterThan(0.5);
    expect(new Set(b.warnings.map((w) => w.id))).toEqual(new Set([100]));
  });

  it('앱은 연 뒤에 저절로 마저 만들고 진단에서 그 알림을 걷는다', async () => {
    clock(5);
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const client = new ModelClient({ createModelWorker: () => new LocalWorker() });
    const app = new IfcApp(root, { client, noViewer: true });
    app.mount();
    const swapped = vi.spyOn(SceneBuilder.prototype, 'swap');
    await app.openFile(new Blob([file(14)]), 'wall.ifc');
    expect(root.querySelector('.diag')!.textContent).toContain('time-budget');
    await until(() => swapped.mock.calls.length && !root.querySelector('.diag')!.textContent!.includes('time-budget'));
    expect(root.querySelector('.status')!.textContent).toMatch(/형상 1개(?! ·)/);
    client.dispose();
  });

  it('겹친 파일의 덜 뚫린 벽도 마저 뚫어 장면에서 바꾼다', async () => {
    clock(5);
    document.body.innerHTML = '<div id="app"></div>';
    const view = new Seen3d();
    const app = new IfcApp(document.getElementById('app')!, { client: worked(), otherClient: worked, viewer: () => asViewer(view) });
    app.mount();
    await app.openFile(new File([file(1)], 'a.ifc'), 'a.ifc');
    await until(() => view.ready);
    expect(await app.layOver([new File([file(14)], 'b.ifc')])).toBe(1);
    const over = (): number => (view.scene?.meshes ?? []).filter((m) => m.id.startsWith('o')).reduce((s, m) => s + meshVolume(m.positions, m.indices!), 0);
    await until(() => over() > 0 && Math.abs(over() - volumeLeft(wall(14))) < 1e-4);
    expect((view.scene?.meshes ?? []).filter((m) => m.id.startsWith('o'))).toHaveLength(1);
    app.closeToStart();
  });
});
