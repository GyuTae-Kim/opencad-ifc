/** 간섭 탭의 시험이 함께 쓰는 도우미(43차부터 clash.test.ts에 있던 것을 45차에 나눴다): 손으로 적은 파일을 견줄 파일로 만들고, 화면을 띄워 탭을 연다 */
import type { Mesh3d } from 'opencad-viewer3d';
import { expect, vi } from 'vitest';
import { IfcApp, readBytes } from '../../src/app/app';
import { runClashes, type ClashAsk, type ClashFile, type ClashResult } from '../../src/app/clash';
import { SceneBuilder } from '../../src/app/scene';
import { TreeModel } from '../../src/app/tree';
import { until } from './fakes';
import { asViewer, client, file, Seen3d, utf8, type Opts, type Part } from './house';

/** 손으로 적은 파일들을 견줄 파일로. 자리는 첫 파일의 원점에서 */
export async function sources(...texts: string[]): Promise<ClashFile[]> {
  let first: readonly number[] | undefined;
  const out: ClashFile[] = [];
  for (const [k, text] of texts.entries()) {
    const c = client();
    const b = new SceneBuilder(k + 1);
    const r = await c.open(1, 'a.ifc', utf8(text), { geometry: true }, { onBatch: (batch) => b.add(batch) }).done;
    const own = r.index!.shift;
    first ??= own;
    const d = own.map((v, i) => v - first![i]!);
    const at = (m: Mesh3d): Mesh3d => {
      if (!m.matrix) return { ...m, origin: (m.origin ?? [0, 0, 0]).map((v, i) => v + d[i]!) as [number, number, number] };
      const t = Float64Array.from(m.matrix);
      for (let i = 0; i < 3; i++) t[12 + i]! += d[i]!;
      return { ...m, matrix: t };
    };
    out.push({ k, name: `f${k}.ifc`, client: c, tree: new TreeModel(r.index!.tree, r.index!.classes), meshes: b.meshes.map(at), box: (id) => b.products.get(id)?.bbox.map((v, i) => v + d[i % 3]!), failed: r.failed, place: () => ({ index: r.index!, into: (p) => p.map((v, i) => v + d[i]!) }) });
  }
  return out;
}
export const find = async (files: ClashFile[], ask: Partial<ClashAsk> = {}): Promise<ClashResult> => (await runClashes(files, { files: files.length > 1 ? 'across' : 'within', classes: ['', ''], least: 0.003, ...ask }, () => undefined, () => false))!;
export const PIPE = { cls: 'IFCPIPESEGMENT', turn: 90 } as const;
export const beam = (g: number, name: string, at: [number, number, number], size: [number, number, number]): Part => ({ g, name, cls: 'IFCBEAM', at, size });

export type Inner = { select(ids: readonly number[]): void; index: { shift: number[] }; builder: { meshes: Mesh3d[] }; vis: { hide(ids: number[]): void } };
export const button = (text: string, at: ParentNode = document): HTMLButtonElement => [...at.querySelectorAll('button')].find((b) => b.textContent === text || b.getAttribute('aria-label') === text)!;
export const panel = (): HTMLElement => document.getElementById('panel-clash')!;
export const rows = (): HTMLElement[] => [...panel().querySelectorAll<HTMLElement>('.compare-row')];
export const names = (at: ParentNode): string[] => [...at.querySelectorAll('.name')].map((x) => x.textContent!);
export const notes = (): string[] => [...panel().querySelectorAll('.note:not([hidden])')].map((n) => n.textContent!);

export async function start(first: string, ...over: string[]) {
  document.body.innerHTML = '<div id="app"></div>';
  const view = new Seen3d();
  const app = new IfcApp(document.getElementById('app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  await expect(app.openFile(new File([first], '건축.ifc'), '건축.ifc')).resolves.toBe(true);
  await until(() => view.ready);
  if (over.length) expect(await app.layOver(over.map((t, i) => new File([t], `설비${i + 1}.ifc`)))).toBe(over.length);
  document.getElementById('tab-clash')!.click();
  await until(() => !!panel().querySelector('.clash-go'));
  const search = async (): Promise<void> => {
    panel().querySelector<HTMLButtonElement>('.clash-go')!.click();
    await until(() => !panel().querySelector('progress'));
  };
  return { app, view, search, inner: app as unknown as Inner };
}
/** 이름으로 찾은 첫 모형 요소의 id */
export function rowId(inner: Inner, name: string): number {
  const t = (inner as unknown as { tree: TreeModel }).tree;
  return t.t.ids[t.t.names.indexOf(name)]!;
}

/** 화면의 「CSV 저장」을 눌러 저장된 글(vi.unstubAllGlobals로 되돌린다). names에는 권한 파일 이름을 적는다 */
export async function save(names: string[] = []): Promise<string> {
  const saved: Blob[] = [];
  vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => (names.push(o.suggestedName), { name: o.suggestedName, createWritable: async () => ({ write: async (b: Blob) => void saved.push(b), close: async () => {} }) }));
  button('CSV 저장', panel()).click();
  await until(() => saved.length > 0);
  return new TextDecoder().decode(await readBytes(saved[0]!));
}
/** 앞 CSV를 고르고 견주기가 끝나기를 기다린다 */
export async function pick(text: string, name = '앞.csv'): Promise<void> {
  const input = panel().querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, 'files', { value: [new File([text], name)], configurable: true });
  input.dispatchEvent(new Event('change'));
  await until(() => !panel().querySelector('progress'));
}
/** 갈래마다의 수(없는 것은 빼고)와 지금 고른 갈래 */
export const groups = (): string[] => [...panel().querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="결과로 거르기"] button')].filter((b) => !b.disabled).map((b) => `${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}${b.textContent}`);
export const lines = (): string[][] => rows().map((r) => [...names(r), r.querySelector('.clash-depth')!.textContent!, ...[...r.querySelectorAll('.sub')].map((s) => s.textContent!)]);

const WALL: Part = { g: 20, name: '벽', at: [0, 0, 0], size: [20000, 200, 3000] };
export const ARCH = file([WALL, { g: 21, name: '이은 벽', at: [19000, 0, 0], size: [200, 3000, 3000] }], { rels: [['IFCRELCONNECTSELEMENTS', '$,@20,@21']] });
/** 벽의 바깥 면에서 deep(mm)만큼 든 덕트(음수면 떨어져 있다). 저마다 1 m씩 옆에 */
export const duct = (g: number, deep: number): Part => ({ g, name: `덕트${g}`, cls: 'IFCDUCTSEGMENT', at: [(g - 30) * 1000, 200 - deep, 500], size: [500, 400, 300] });
export const mep = (list: [number, number][], o: Opts = {}): string => file(list.map(([g, d]) => duct(g, d)), o);
