import type { ElementInfo, ModelIndexData, PropertySetView, PropertyView } from '../../../src/contracts';
import { FakeStore } from './fakeStore';
import { IFC2X3_SAMPLE, IFC4_SAMPLE, IFC4X3_SAMPLE, NO_PROJECT_SAMPLE } from './fixtures';

export const ifc4 = () => new FakeStore(IFC4_SAMPLE);
export const ifc2x3 = () => new FakeStore(IFC2X3_SAMPLE);
export const ifc4x3 = () => new FakeStore(IFC4X3_SAMPLE);
export const bare = () => new FakeStore(NO_PROJECT_SAMPLE);

type Tree = ModelIndexData['tree'];

/** 노드의 자식 노드 번호들(연결 목록 순서) */
export function childNodes(t: Tree, node: number): number[] {
  const out: number[] = [];
  for (let c = t.first[node]!; c >= 0; c = t.next[c]!) out.push(c);
  return out;
}
/** 노드의 자식 id들 */
export function childIds(t: Tree, node: number): number[] {
  return childNodes(t, node).map((n) => t.ids[n]!);
}
export function nodeOfId(t: Tree, id: number): number {
  return t.ids.indexOf(id);
}

export function set(info: ElementInfo, name: string, source?: 'occurrence' | 'type'): PropertySetView | undefined {
  return info.sets.find((s) => s.name === name && (!source || s.source === source));
}
export function prop(s: PropertySetView | undefined, name: string): PropertyView | undefined {
  return s?.props.find((p) => p.name === name);
}
