/** 켜로 된 것들의 모형을 파일 하나나 둘로 열어 짝마다의 겹친 부피를 재고, 따로 셈한 답과 견준다(62차) */
import type { ExpressId } from '../../src/contracts';
import { ModelClient } from '../../src/app/client';
import { measurePairs, type Into } from '../../src/app/laplayers';
import { hasVolume, type PairLap } from '../../src/app/laptext';
import type { Members } from '../../src/app/clash';
import { TreeModel } from '../../src/app/tree';
import { guid, solidIfc, type El } from '../worker/solidifc';
import type { Scene } from './layerscene';
import { LocalWorker } from './localworker';

type Opts = NonNullable<Parameters<typeof solidIfc>[1]>;
export interface Opened extends Members {
  intos: Into[];
  close(): void;
}
/** 파일들을 열어 요소마다의 번호를 준다. 요소의 차례는 파일의 차례, 그 안에서 적힌 차례다 */
export async function openAll(files: { els: readonly El[]; opts?: Opts }[]): Promise<Opened> {
  const out: Members['files'] = [];
  const shifts: readonly number[][] = [];
  const [file, id]: [number[], ExpressId[]] = [[], []];
  for (const [f, { els, opts }] of files.entries()) {
    const client = new ModelClient({ createModelWorker: () => new LocalWorker() });
    const r = await client.open(1, `f${f}.ifc`, new TextEncoder().encode(solidIfc(els, opts)).buffer as ArrayBuffer, { geometry: false }).done;
    out.push({ k: f, name: `f${f}.ifc`, client, tree: new TreeModel(r.index!.tree, r.index!.classes) });
    (shifts as number[][]).push([...r.index!.shift]);
    for (const e of await client.byGuid(els.map((x) => guid(x.g)))) {
      file.push(f);
      id.push(e);
    }
  }
  const intos = shifts.map((s, f): Into => (f ? (p) => p.map((v, k) => v + s[k]! - shifts[0]![k]!) : undefined));
  return { files: out, file: Uint16Array.from(file), id: Uint32Array.from(id), boxes: new Float64Array(0), intos, close: () => out.forEach((x) => x.client.dispose()) };
}
export async function measureAll(o: Opened, pairs: readonly { a: number; b: number }[]): Promise<PairLap[]> {
  const got: PairLap[] = [];
  if (!(await measurePairs(o, o.intos, pairs, (i, l) => void (got[i] = l!), () => undefined, () => false))) throw new Error('도중에 멈춤');
  return got;
}

/** 답의 자리마다의 부피(mm³)를 한쪽 요소의 켜마다로 더한다. 얇게 스친 자리(0.1 mm가 안 되는 두께)는 없다 */
export function sideOf(cells: ReadonlyMap<string, number>, end: 0 | 1, slots: NonNullable<Scene['slots'][0]>, back: boolean): { name: string; thick: number; volume: number }[] {
  const list = slots.map((s) => ({ ...s, volume: 0 }));
  for (const [k, v] of cells) list[Number(k.split(',')[end])]!.volume += v * 1e-9;
  return (back ? list.reverse() : list).filter((s) => s.volume > 0);
}
/** 짝 하나를 답과 견준다. 맞으면 null, 다르면 무엇이 다른지. 형상의 꼭짓점은 Float32(4 m에서 2.4e-7 m)라 넓이가 몇 m²인 자리의 부피는 1 cm³까지 어긋난다 */
export function differs(got: PairLap, want: ReadonlyMap<string, number> | undefined, s: Scene, [a, b]: readonly [number, number]): string | null {
  if (!hasVolume(got)) return `부피를 비움 ${got.why}`;
  const whole = [...(want?.values() ?? [])].reduce((t, v) => t + v, 0) * 1e-9;
  const tol = 1e-6;
  if (Math.abs(got.volume - whole) > tol) return `부피 ${got.volume} ≠ ${whole}`;
  for (const [i, e] of [a, b].entries()) {
    const [mine, slots] = [got.sides[i]!, s.slots[e]!];
    if (!slots) {
      if (mine !== null) return `켜가 없는데 ${JSON.stringify(mine)}`;
      continue;
    }
    if (!Array.isArray(mine)) return `켜를 비움 ${mine}`;
    const say = (l: readonly { name: string; thick?: number }[]): string => l.map((x) => `${x.name} ${Math.round(x.thick! * 1e4) / 1e4}`).join();
    const own = sideOf(want ?? new Map(), i as 0 | 1, slots, s.back[e]!);
    if (say(mine) !== say(own.map((x) => ({ ...x, thick: x.thick / 1000 })))) return `켜 ${say(mine)} ≠ ${say(own.map((x) => ({ ...x, thick: x.thick / 1000 })))}`;
    const bad = mine.findIndex((x, k) => Math.abs(x.volume - own[k]!.volume) > tol);
    if (bad >= 0) return `켜 ${bad}의 부피 ${mine[bad]!.volume} ≠ ${own[bad]!.volume}`;
    if (Math.abs(mine.reduce((t, x) => t + x.volume, 0) - got.volume) > 1e-12) return '켜의 합이 전체와 다름';
  }
  return null;
}
