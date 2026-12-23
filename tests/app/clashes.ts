/** 간섭 탭의 시험이 함께 쓰는 도우미(43차부터 clash.test.ts에 있던 것을 45차에 나눴다): 손으로 적은 파일을 견줄 파일로 만들고, 화면을 띄워 탭을 연다 */
import type { Mesh3d } from 'opencad-viewer3d';
import { expect } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { runClashes, type ClashAsk, type ClashFile, type ClashResult } from '../../src/app/clash';
import { SceneBuilder } from '../../src/app/scene';
import { TreeModel } from '../../src/app/tree';
import { until } from './fakes';
import { asViewer, client, Seen3d, utf8, type Part } from './house';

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
    out.push({ k, name: `f${k}.ifc`, client: c, tree: new TreeModel(r.index!.tree, r.index!.classes), meshes: b.meshes.map(at), box: (id) => b.products.get(id)?.bbox.map((v, i) => v + d[i % 3]!), failed: r.failed });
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
