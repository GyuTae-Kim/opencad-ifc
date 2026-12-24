/**
 * 형상을 도우미 워커와 나눠 만들기(74차 — src/worker/crew.ts). 도우미는 진짜 본체(Helper)를 그 자리에서 돌린다.
 * 시계(performance.now)는 부를 때마다 5 ms씩 간다: 시간 한도에 걸리는지가 컴퓨터가 바쁜 때와 상관없이 늘 같고, 도우미의 시계만 빠르게 해
 * 붐비는 컴퓨터를 흉내 낼 수 있다.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { WorkerLike } from '../../src/app/client';
import { SceneBuilder } from '../../src/app/scene';
import type { FromGeom, FromModel } from '../../src/contracts';
import { buildProducts, planProductJob, resetGeometrySession } from '../../src/ifc/geom';
import { createStore } from '../../src/ifc/parse';
import { loadSchema } from '../../src/ifc/schema';
import { StepFile } from '../../src/kernel/part21';
import { crewSize, type FromHelper, Helper, SPLIT_BYTES, type ToHelper, unitsOf } from '../../src/worker/crew';
import { ModelSession } from '../../src/worker/session';

const guid = (n: number): string => `0${String(n).padStart(21, '0')}`;

/**
 * 벽 70장(16장마다 개구부 하나), 창 70개와 의자 6개(형식의 형상을 나눠 씀)에 다음을 섞은 IFC4.
 * - 읽지 못하는 단면을 함께 쓰는 벽 셋: 경고는 처음 것에만 나고 나머지는 말없이 형상이 없다
 * - 읽지 못하는 항목이 든 형식을 함께 쓰는 문 셋과, 의자의 형식과 그 문의 형식을 함께 쓰는 가구 하나. 혼자 만들 때는 문이 먼저지만, 나눌 때는
 *   의자들의 묶음에 들어 문보다 먼저 만들어진다
 * - 구멍 셋을 판 형식을 쓰는 벽 둘. 뒤의 것(grille)은 저만의 구멍 여덟을 더 판다: 앞의 벽이 형식을 만들어 두었을 때만 시간 안에 든다
 * - 구멍 셋을 판 다른 형식을 쓰는 벽 둘. 앞의 것은 저만의 구멍 아홉을 먼저 파느라 형식을 덜 만든 채 시간을 다 쓴다(late = 두 벽).
 *   뒤의 것은 시간이 남아 형식을 온전히 만들어 쓴다
 * - 창의 형식도 작은 구멍 넷을 하나씩 판다. 그래서 붐비는 도우미는 덜 판 창을 만들고, 모델 워커는 다 판 창을 만든다
 * - 작은 구멍 넷을 하나씩 파는 바닥(혼자 만들면 시간 안)과 열넷을 파는 바닥(한도를 넘어 못 판다)
 */
function hall(): { bytes: Uint8Array; slabs: [number, number]; doors: number[]; bad: number[]; both: number; grille: number; late: number[]; plain: number } {
  const lines: string[] = [];
  const add = (text: string): number => lines.push(`#${lines.length + 1}=${text};`);
  const root = (cls: string, name: string, rest: string): number => add(`${cls}('${guid(lines.length + 1)}',$,'${name}',${rest})`);
  const at = (x: number, y = 0, z = 0): number => add(`IFCAXIS2PLACEMENT3D(#${add(`IFCCARTESIANPOINT((${x}.,${y}.,${z}.))`)},$,$)`);
  const list = (ids: number[]): string => ids.map((id) => `#${id}`).join(',');
  const origin = at(0);
  const up = add('IFCDIRECTION((0.,0.,1.))');
  const flat = add(`IFCAXIS2PLACEMENT2D(#${add('IFCCARTESIANPOINT((0.,0.))')},$)`);
  const world = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,#${origin},$)`);
  const body = add(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#${world},$,.MODEL_VIEW.,$)`);
  const units = add(`IFCUNITASSIGNMENT((#${add('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)')}))`);
  const project = root('IFCPROJECT', 'Hall', `$,$,$,$,(#${world}),#${units}`);
  const ground = add(`IFCLOCALPLACEMENT($,#${origin})`);
  const storey = root('IFCBUILDINGSTOREY', '1F', `$,$,#${ground},$,$,.ELEMENT.,0.`);
  root('IFCRELAGGREGATES', 'a', `$,#${project},(#${storey})`);
  const rect = (w: number, d: number): number => add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,#${flat},${w}.,${d}.)`);
  const box = (profile: number, h: number, place = origin): number => add(`IFCEXTRUDEDAREASOLID(#${profile},#${place},#${up},${h}.)`);
  const rep = (items: number[]): number => add(`IFCSHAPEREPRESENTATION(#${body},'Body','SolidModel',(${list(items)}))`);
  const map = (items: number[]): number => add(`IFCREPRESENTATIONMAP(#${origin},#${rep(items)})`);
  const still = add(`IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,#${add('IFCCARTESIANPOINT((0.,0.,0.))')},$,$)`);
  const mapped = (source: number): number => add(`IFCMAPPEDITEM(#${source},#${still})`);
  const all: number[] = [];
  const put = (cls: string, items: number[], tail: string): number => {
    const place = add(`IFCLOCALPLACEMENT(#${ground},#${at((all.length % 20) * 2000, Math.floor(all.length / 20) * 2000)})`);
    const id = root(cls, `E${all.length}`, `$,$,#${place},#${add(`IFCPRODUCTDEFINITIONSHAPE($,$,(#${rep(items)}))`)},$${tail}`);
    all.push(id);
    return id;
  };
  const cut = (n: number): number => {
    const holes = map(Array.from({ length: n }, (_, k) => box(rect(20, 20), 400, at((k % 10) * 60 - 300, Math.floor(k / 10) * 60 - 300, -100))));
    return add(`IFCBOOLEANRESULT(.DIFFERENCE.,#${box(rect(1500, 1500), 200)},#${mapped(holes)})`);
  };
  const slots = map([cut(3)]);
  const plain = put('IFCWALL', [mapped(slots)], ',.STANDARD.');
  const grille = put('IFCWALL', [mapped(slots), cut(8)], ',.STANDARD.');
  const shelf = map([cut(3)]);
  const late = [[cut(9), mapped(shelf)], [mapped(shelf)]].map((items) => put('IFCWALL', items, ',.STANDARD.'));
  const unread = add(`IFCSECTIONEDSPINE($,(#${rect(5, 5)}),(#${origin}))`);
  const doorMap = map([box(rect(900, 40), 2000), unread]);
  const seat = map([box(rect(400, 400), 450)]);
  put('IFCFURNITURE', [mapped(seat)], ',$');
  const broken = add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#${unread})`);
  const bad: number[] = [];
  for (let k = 0; k < 70; k++) {
    const wall = put('IFCWALL', [k % 30 === 5 ? box(broken, 100) : box(rect(1000 + k, 200), 3000)], ',.STANDARD.');
    if (k % 30 === 5) bad.push(wall);
    if (k % 16) continue;
    const hole = root('IFCOPENINGELEMENT', 'o', `$,$,#${add(`IFCLOCALPLACEMENT(#${ground},#${origin})`)},#${add(`IFCPRODUCTDEFINITIONSHAPE($,$,(#${rep([box(rect(300, 900), 1000)])}))`)},$,.OPENING.`);
    root('IFCRELVOIDSELEMENT', 'v', `$,#${wall},#${hole}`);
  }
  const doors = [0, 1, 2].map(() => put('IFCDOOR', [mapped(doorMap)], ',2000.,900.,.DOOR.,.NOTDEFINED.,$'));
  const panes = map([cut(4), box(rect(700, 20), 1300)]);
  const both = put('IFCFURNITURE', [mapped(seat), mapped(doorMap)], ',$');
  for (let k = 0; k < 70; k++) put('IFCWINDOW', [mapped(panes)], ',1200.,800.,.WINDOW.,.NOTDEFINED.,$');
  for (let k = 0; k < 4; k++) put('IFCFURNITURE', [mapped(seat)], ',$');
  const slabs = [4, 14].map((n) => put('IFCSLAB', [cut(n)], ',.FLOOR.')) as [number, number];
  root('IFCRELCONTAINEDINSPATIALSTRUCTURE', 'c', `$,(${list(all)}),#${storey}`);
  const text = `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('hall.ifc','2026-12-25T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
  // 나눠 만드는 크기로: 파일의 끝 표시 뒤의 빈칸은 읽지 않는다
  const bytes = new Uint8Array(4 * SPLIT_BYTES + text.length).fill(0x20);
  new TextEncoder().encodeInto(text, bytes);
  return { bytes, slabs, doors, bad, both, grille, late, plain };
}

const MM = { lengthToMetre: 0.001, angleToRad: 1, shift: [0, 0, 0] as [number, number, number] };
const speed = new AsyncLocalStorage<number>();
let clock = 0;
let real: () => number;
let model: ReturnType<typeof hall>;
beforeAll(() => {
  real = performance.now;
  performance.now = () => (clock += 5 * (speed.getStore() ?? 1));
  model = hall();
});
afterAll(() => {
  performance.now = real;
});

/** 그 자리에서 도는 도우미 워커(모델 워커의 대역이 아니다). tune이 거짓을 주면 그 답을 넘기지 않는다 */
class Mate {
  onmessage: ((ev: MessageEvent) => unknown) | null = null;
  onerror: ((ev: ErrorEvent) => unknown) | null = null;
  onmessageerror: ((ev: MessageEvent) => unknown) | null = null;
  readonly got: string[] = [];
  answers = 0;
  stopped = false;
  private readonly helper = new Helper((data) => setTimeout(() => !this.stopped && this.tune(this, data) && this.onmessage?.({ data } as MessageEvent), 0));
  constructor(
    private readonly tune: (me: Mate, data: FromHelper) => boolean,
    private readonly pace: number,
  ) {}
  postMessage(msg: unknown): void {
    this.got.push((msg as ToHelper).t);
    setTimeout(() => !this.stopped && speed.run(this.pace, () => void this.helper.receive(msg as ToHelper)), 0);
  }
  terminate(): void {
    this.stopped = true;
  }
}

interface Seen {
  /** 요소마다 화면에 닿는 것 모두(그물·자리·색·상태·경고) */
  of: Map<number, string>;
  /** 요소마다의 상태와 경고 */
  state: Map<number, string>;
  /** 요소마다의 삼각형 수 */
  size: Map<number, number>;
  /** 장면에 놓인 차례 */
  scene: string;
  done: { products: number; failed: number };
  mates: Mate[];
  posts: string[];
}
/** 연 결과. helpers가 0이면 혼자 */
async function open(helpers: number, o: { tune?: (me: Mate, data: FromHelper) => boolean; pace?: number; spawn?: (k: number) => WorkerLike; during?: (s: ModelSession, m: FromModel | FromGeom) => void } = {}): Promise<Seen> {
  const mates: Mate[] = [];
  const builder = new SceneBuilder(1);
  const keys = new Set<string>();
  const posts: string[] = [];
  let done = { products: 0, failed: 0 };
  const session: ModelSession = new ModelSession(
    (m) => {
      posts.push(m.t);
      if (m.t === 'batch') {
        for (const { key } of m.batch.meshes) if (keys.has(key)) throw new Error(`두 번 온 그물 ${key}`);
          else keys.add(key);
        builder.add(m.batch);
        // 그물은 그것을 쓰는 조각과 함께 오거나 먼저 온다
        if (builder.pendingPieces) throw new Error('그물보다 먼저 온 조각');
      } else if (m.t === 'geometryDone') {
        if (m.order) builder.arrange(m.order);
        done = { products: m.products, failed: m.failed };
      }
      o.during?.(session, m);
    },
    () => {
      if (o.spawn) return o.spawn(mates.length);
      const mate = new Mate(o.tune ?? (() => true), o.pace ?? 1);
      mates.push(mate);
      return mate;
    },
  );
  await session.receive({ t: 'open', req: 1, model: 1, name: 'hall.ifc', bytes: model.bytes.slice().buffer, opts: { geometry: true, helpers } });
  const state = new Map([...builder.products].map(([id, p]) => [id, p.status as string]));
  for (const w of builder.warnings) state.set(w.id, `${state.get(w.id)} ${w.code} ${w.detail ?? ''}`);
  const drawn = new Map<number, string[]>();
  const size = new Map<number, number>();
  for (const m of builder.meshes) {
    const id = Number(m.group!.split(':')[1]);
    size.set(id, (size.get(id) ?? 0) + m.indices!.length / 3);
    (drawn.get(id) ?? drawn.set(id, []).get(id)!).push(`${m.id} ${m.color} ${m.matrix} ${m.closed} ${m.positions} ${m.indices} ${m.normals} ${m.edges}`);
  }
  const of = new Map([...builder.products].map(([id, p]) => [id, `${state.get(id)} ${p.bbox} ${drawn.get(id)}`]));
  return { of, state, size, scene: [...builder.meshes.map((m) => m.id), ...builder.products.keys(), ...builder.failed, ...builder.warnings.map((w) => `${w.id} ${w.code}`)].join(), done, mates, posts };
}
const differ = (a: Seen, b: Seen): number[] => [...new Set([...a.of.keys(), ...b.of.keys()])].filter((id) => a.of.get(id) !== b.of.get(id));

describe('형상을 나눠 만들기', () => {
  let alone: Seen;
  beforeAll(async () => {
    alone = await open(0);
  });

  it('혼자 만들 때의 답이 이 시험이 뜻한 대로다', () => {
    const state = (id: number): string => alone.state.get(id)!;
    const { slabs, doors, bad, both, grille, late, plain } = model;
    expect(alone.mates).toHaveLength(0);
    expect(slabs.map(state)).toEqual(['ok', expect.stringContaining('partial time-budget')]);
    // 형식을 읽다 난 경고는 그것을 처음 만든 문에만 난다
    expect(doors.map(state)).toEqual(['partial unsupported-item IFCSECTIONEDSPINE', 'ok', 'ok']);
    expect([both, grille].map(state)).toEqual(['ok', 'ok']);
    expect(bad.map(state)).toEqual([expect.stringMatching(/^failed .*bad-profile-curve/), 'failed', 'failed']);
    // 앞의 벽이 시간을 다 써 덜 만든 형식을 뒤의 벽이 말없이 함께 쓰지 않는다
    expect(late.map(state)).toEqual([expect.stringMatching(/^partial time-budget/), 'ok']);
    expect(alone.size.get(late[1]!)).toBe(alone.size.get(plain));
    expect(alone.done).toEqual({ products: 155, failed: 3 });
  });

  it('도우미가 몇이든, 붐벼서 느리든, 만들다 죽든 요소마다의 답과 장면의 차례가 혼자일 때와 같다', async () => {
    const runs: [string, Seen][] = [
      ['둘', await open(2)],
      ['넷', await open(4)],
      // 도우미의 시계가 세 배로 간다: 넷을 파는 바닥도 도우미에서는 한도를 넘는다
      ['붐빔', await open(3, { pace: 3 })],
      ['죽음', await open(3, { tune: (me) => ++me.answers < 2 || (me.onerror?.({ message: 'boom' } as ErrorEvent), false) })],
      ['사본을 둘 메모리가 없음', await open(2, { tune: (me, m) => m.t !== 'made' || (me.onmessage?.({ data: { t: 'lost' } } as MessageEvent), false) })],
    ];
    expect(runs.map(([name, r]) => [name, differ(alone, r), r.done])).toEqual(runs.map(([name]) => [name, [], alone.done]));
    expect(new Set(runs.map(([, r]) => r.scene)).size).toBe(1);
    // 도우미는 형상을 다 만들면 모두 끝낸다
    expect(runs.flatMap(([, r]) => r.mates).map((m) => m.stopped)).toEqual(new Array(14).fill(true));
    // 도우미가 정말 만들었다
    expect(runs[1]![1].mates.map((m) => m.got.slice(0, 2))).toEqual(new Array(4).fill(['help', 'units']));
  });

  it('워커 안에서 워커를 띄우지 못하면 전처럼 혼자 만든다', async () => {
    const r = await open(4, {
      spawn: () => {
        throw new ReferenceError('Worker is not defined');
      },
    });
    expect(differ(alone, r)).toEqual([]);
    expect(r.scene).toBe(alone.scene);
  });

  it('아무 말 없이 멈춘 도우미의 몫은 모델 워커가 만든다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      let over = false;
      const run = open(1, { tune: () => false }).finally(() => (over = true));
      while (!over) await vi.advanceTimersByTimeAsync(1000);
      expect(differ(alone, await run)).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('형상을 만들다 그만두면 도우미를 모두 끝내고 더 보내지 않는다', async () => {
    let first = true;
    const r = await open(3, {
      during: (s, m) => {
        if (m.t !== 'batch' || !first) return;
        first = false;
        void s.receive({ t: 'cancel', req: 1 });
      },
    });
    expect(r.mates.map((m) => m.stopped)).toEqual([true, true, true]);
    expect(r.posts.at(-1)).toBe('error');
    expect(r.posts).not.toContain('geometryDone');
    expect(r.of.size).toBeLessThan(alone.of.size);
  });
});

describe('나누는 법', () => {
  it('한도에 닿은 제품은 미루고, 덜 만든 그물은 함께 쓰는 것이라도 보내지 않는다', async () => {
    const store = createStore(new StepFile(model.bytes), await loadSchema('IFC4'));
    const jobs = ['IFCFURNITURE', 'IFCWINDOW'].flatMap((cls) => [...store.idsOf(cls)].filter((_, k) => k === 0 || k === 2)).map((id) => planProductJob(store, id, MM)!);
    const build = (budgetMs: number): { ok: number[]; meshes: number; again: number[] } => {
      const again: number[] = [];
      resetGeometrySession(store);
      const batch = buildProducts(store, jobs, { ...MM, budgetMs }, again);
      return { ok: batch.products.map((p) => p.id), meshes: batch.meshes.length, again };
    };
    const [seat, seat2, pane, pane2] = jobs.map((j) => j.id);
    expect(build(50)).toEqual({ ok: [seat, seat2, pane, pane2], meshes: 2, again: [] });
    expect(build(12)).toEqual({ ok: [seat, seat2], meshes: 1, again: [pane, pane2] });
  });

  it('작은 파일은 나누지 않고, 커질수록 더 띄우되 사본이 메모리를 넘지 않는 만큼만 띄운다', () => {
    const MB = 2 ** 20;
    expect([SPLIT_BYTES - 1, SPLIT_BYTES, 20 * MB, 100 * MB, 300 * MB, 600 * MB, 1000 * MB].map((n) => crewSize(n, 4, 8))).toEqual([0, 1, 2, 4, 2, 1, 0]);
    expect(crewSize(100 * MB, 4, 4)).toBe(3);
    expect(crewSize(100 * MB, 2, 8)).toBe(2);
    expect(crewSize(100 * MB, 0, 8)).toBe(0);
  });

  it('같은 형식의 형상을 쓰는 제품은 한 묶음에 모으고, 보일 차례의 무리는 섞지 않는다', async () => {
    const store = createStore(new StepFile(model.bytes), await loadSchema('IFC4'));
    const of = (cls: string): number[] => [...store.idsOf(cls)];
    const mixed = of('IFCWINDOW').flatMap((id, k) => [id, ...(k < 6 ? [of('IFCFURNITURE')[k]!] : [])]);
    const units = unitsOf(store, [of('IFCWALL'), mixed]);
    expect(units.map((u) => [store.typeName(u[0]!), u.length, new Set(u.map((id) => store.typeName(id))).size])).toEqual([
      ['IFCWALL', 2, 1],
      ['IFCWALL', 2, 1],
      ['IFCWALL', 64, 1],
      ['IFCWALL', 6, 1],
      ['IFCWINDOW', 64, 1],
      ['IFCFURNITURE', 6, 1],
      ['IFCWINDOW', 6, 1],
    ]);
  });
});
