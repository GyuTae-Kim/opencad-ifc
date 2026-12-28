/**
 * 형상에서 셈한 수량(53차) — 모델 워커 쪽. 수량(Qto)이 없는 파일에서도 부피·넓이·길이를 일람표·색칠·속성 칸·CSV에서 보게 한다.
 * 무엇을 어떻게 재는지는 src/app/solidgauge.ts(간섭 셈과 같은 닫힘 판정). 여기서는 요소의 형상을 만들어 재고, 모형 단위로 바꾸고, 파일에 적힌 수량과 견준다.
 *
 * - 화면에 그린 그물(float32 · 원 12~64토막)이 아니라 요소 가까이에 원점을 두고 다시 만든 형상을 잰다. 원은 한 바퀴를 적어도 128토막으로 나눠 넓이가 0.04% 안으로 맞는다
 * - 처음 쓸 때 나눠 받고, 물은 요소만 셈하며, 잠깐씩 나눠 셈한다(step). 편집은 형상을 바꾸지 않으므로 한 번 잰 것은 문서를 닫을 때까지 쥔다
 * - 요소끼리 겹친 곳(57차)은 물었을 때만 셈한다(src/app/lapvolume.ts). 부피를 낸 요소만 보고, 형상은 삼각형 KEEP개까지만 쥐며 모자라면 다시 만든다.
 *   켜의 자리는 재질마다 나눌 때 정한 것(materialcut.ts Laid)을 그대로 쓴다. 켜마다 재질 사이와 일람표의 줄을 가리고, 간섭 탭에는 형상과 함께 준다(solids — 62차)
 * - 파일의 수량과 견주는 것은 뜻이 같은 것만이다(buildingSMART IFC4.3의 Qto_ 여섯 세트를 직접 읽음). 1%보다 많이 다르면 「다름」 — 어느 쪽이 맞는지는 말하지 않는다
 */
import { UNNAMED_LAYER } from '../contracts';
import type { DeckList, DeckShape, DrawnLayers, EntityStore, ExpressId, FrameFact, FrameList, FrameShape, LapSolid, MaterialSplit, Measuring, OverlapRows, ProductJob, ShapeKey, ShapeMatch, ServiceFact, ServiceList, ServiceShape, ShapeOverlap, ShapePath, ShapeQuantity, WallFact, WallList, WallShape } from '../contracts';
import { finish, type Shape, shapeOf } from '../app/clashgeom';
import { gaugeDeck } from '../app/deckgauge';
import { gaugeFrame } from '../app/framegauge';
import { type Cuts, type Kin, lapVolumes, moveCuts } from '../app/lapvolume';
import { CUT_WHY } from '../app/layersplit';
import { gaugeRun, type RunHint } from '../app/rungauge';
import { blank, closed, contact, type Gauge, type GaugeKind, gaugeShape, KEYS, overlaps, WHY } from '../app/solidgauge';
import { closeBy, placeOf, type Prints, shapePrint } from '../ifc/compare';
import { buildProducts, extrusionOf, type GeomOptions, planProductJob, productBody, resetGeometrySession } from '../ifc/geom';
import { diskOf } from '../ifc/geom/disk';
import { type MaterialForm, materialForm, type MaterialName, materialSet, modelUnits, type PathValue, propEntry, setShapeValues, type UnitInfo, wholeOf } from '../ifc/model';
import { deckFacts } from '../ifc/model/decks';
import { frameFacts } from '../ifc/model/frames';
import { portsBy, serviceFacts } from '../ifc/model/services';
import { attr, idsOf, isA, ref, refs, textAttr, withUnit } from '../ifc/model/util';
import { piecesOf, wallFacts } from '../ifc/model/walls';
import { aspectPieces, type Cut, cutKey, cutMaterials, cutPlain, faced, type Laid, type Piece, layerWay, topLayer, upOf } from './materialcut';

/** 원 한 바퀴의 토막(넓이가 (2π/128)²/6 = 0.04% 작다) */
const ROUND = 128;
/** 기둥과 보가 서로 겹친 데를 셈할 때의 것(86차 — 넓이가 1%쯤 작다)과, 삼각형이 이보다 적으면 다시 짓지 않는 수 */
const COARSE = 24;
/** 관의 단면을 볼 때의 것(94차). 지름은 꼭짓점이 놓인 원에서 읽으므로 성겨도 같다 */
const TUBE = 64;
const PLAIN = 64;
/** 한 번에 셈하는 시간(ms) — 사이사이 다른 질의가 끼어든다 */
const STEP_MS = 200;
/** 파일의 수량과 다르다고 보는 몫 */
const APART = 0.01;

/** 겹친 곳을 셈할 때 쥐고 있을 형상의 삼각형 수(하나에 200바이트쯤) */
const KEEP = 300_000;

/** 재료가 없어 수량을 내지 않는 것 */
const VOID = ['IfcFeatureElementSubtraction', 'IfcVirtualElement', 'IfcAnnotation', 'IfcGrid', 'IfcPositioningElement', 'IfcPort'];
/** 어느 쪽이 길이인지 정해진 갈래(곧은 부재) */
const LINE = ['IfcBeam', 'IfcColumn', 'IfcMember', 'IfcPile', 'IfcFlowSegment', 'IfcReinforcingBar', 'IfcTendon'];
/** 견줄 수 있는 파일 수량: 클래스와 세트 이름의 가운데 말, 수량 이름 → 형상 값 */
const BASE: readonly [cls: string, set: string, Readonly<Record<string, ShapeKey>>][] = [
  ['IfcWall', 'Wall', { NetVolume: 'volume', NetSideArea: 'face', Length: 'length' }],
  ['IfcSlab', 'Slab', { NetVolume: 'volume', NetArea: 'face' }],
  ['IfcPlate', 'Plate', { NetVolume: 'volume', NetArea: 'face' }],
  ...['Beam', 'Column', 'Member'].map((n): [string, string, Record<string, ShapeKey>] => [`Ifc${n}`, n, { NetVolume: 'volume', NetSurfaceArea: 'surface', Length: 'length' }]),
];

/** 잰 것과, 파일의 길이와 견줄 수 없게 깎인 것인지(개구부 · 불리언) */
interface Made extends Gauge {
  cut: boolean;
  /** 형상의 상자와, 그 좌표에 배치 원점을 더하면 모형의 좌표(m)가 되는 자리(겹친 곳을 찾을 때 — 57차) */
  box?: Float64Array;
  from?: V3;
}
/** 겹친 곳을 가를 요소의 자리들: 두께가 있는 켜나 이름 붙은 부분마다 하나. 자리가 하나뿐이면 cuts가 없다 */
interface Seats {
  parts: Laid['of'];
  /** 켜의 경계(배치 원점의 좌표) */
  cuts?: Cuts;
}
/** 겹친 곳을 셈할 형상과, 그 좌표에 배치 원점을 더하면 모형의 좌표(m)가 되는 자리 */
interface Held {
  shape: Shape;
  from: V3;
  of?: number[];
}
/** 잰 관과, 그 좌표에 더하면 장면 좌표가 되는 자리 */
type RunSeat = ServiceShape & { at: V3 };
type V3 = [number, number, number];
const plus = (a: Readonly<V3>, b: Readonly<V3>, k = 1): V3 => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
/** 두께가 없는 막까지 앞뒤로 같은 켜인지 */
const same = (l: WallFact['layers']): boolean => l.every((x, i) => ((o) => o.name === x.name && Math.abs(o.thick - x.thick) < 1e-6)(l[l.length - 1 - i]!));

export class QuantityBook {
  private readonly made = new Map<ExpressId, Made>();
  /** 재질마다 나눈 것(56차 — 물었을 때만). 부피를 비운 요소는 null */
  private readonly cuts = new Map<ExpressId, Cut | null>();
  /** 형상 정의와 놓인 방향이 같은 요소는 한 번만 재고 나눈다 */
  private readonly twins = new Map<string, Made>();
  private readonly cutTwins = new Map<string, Cut>();
  private readonly prints: Prints = new Map();
  private busy: { id: ExpressId; run: Generator<void, void> } | null = null;
  /** 겹친 곳을 셈하던 것과 그 진행(0~1). late면 요소의 부피부터 셈한 것이라 진행의 앞 반은 그것이다 */
  private laps: { ids: Uint32Array; lines: OverlapRows | undefined; run: Generator<void, ShapeOverlap> | null; at: number; late: boolean } | null = null;
  /** 도면에 나눠 그릴 켜를 묻는 요소들과 그 재질의 꼴 */
  private drawn: { ids: Uint32Array; forms: (MaterialForm | null)[] } | null = null;
  /** 벽 종류표에 줄 벽들(83차)과 지금 만드는 것 */
  private walling: { facts: WallFact[]; out: WallShape[]; run: Generator<void, WallShape> | null } | null = null;
  /** 기둥과 보도(86차) */
  private framing: { facts: FrameFact[]; out: FrameShape[]; run: Generator<void, FrameShape> | null; twins: Map<string, { made: FrameShape; spot: V3 }> } | null = null;
  /** 바닥과 지붕과 천장도(88차) */
  private decking: (ReturnType<typeof deckFacts> & { out: DeckShape[]; run: Generator<void, DeckShape> | null; twins: Map<string, { made: DeckShape; spot: V3 }> }) | null = null;
  /** 관과 덕트와 보온도(94차). ends는 형상의 좌표 그대로다(at을 더하면 장면 좌표) */
  private piping: { facts: ServiceFact[]; out: (ServiceShape | undefined)[]; ports: Map<ExpressId, ExpressId[]>; run: Generator<void, RunSeat> | null; twins: Map<string, { made: RunSeat; spot: V3 }> } | null = null;
  private readonly added: ReadonlySet<ExpressId>;

  constructor(
    private readonly store: EntityStore,
    private readonly geom: GeomOptions,
  ) {
    this.added = new Set(Array.from(idsOf(store, 'IfcRelProjectsElement'), (r) => ref(attr(store, r, 'RelatingElement'))));
    setShapeValues(store, { value: (id, path) => this.value(id, path), why: (id, key) => this.why(id, key), split: (id) => this.split(id) });
  }

  /** ids를 이어서 셈한다(시간이 다 되었어도 한 걸음은 나아간다). split이면 재질마다 나누기까지. 정한 시간 안에 다 했으면 null */
  step(ids: ArrayLike<ExpressId>, split = false, ms = STEP_MS): Measuring | null {
    const end = performance.now() + ms;
    const done = (id: ExpressId): boolean => this.made.has(id) && (!split || this.cuts.has(id));
    let measured = 0;
    let moved = false;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]!;
      if (!done(id)) {
        if (moved && performance.now() > end) break;
        moved = true;
        while (!done(id)) {
          if (this.busy?.id !== id) this.busy = { id, run: this.work(id, split) };
          if (this.busy.run.next().done) this.busy = null;
          else if (performance.now() > end) return { measured, of: ids.length };
        }
      }
      measured++;
    }
    return measured < ids.length ? { measured, of: ids.length } : null;
  }

  /** 요소 하나를 재고(아직이면) 재질마다 나눈다(split) */
  private *work(id: ExpressId, split: boolean): Generator<void, void> {
    const { store } = this;
    const kind: GaugeKind = LINE.some((n) => isA(store, id, n)) ? 'line' : faced(store, id);
    const print = VOID.some((n) => isA(store, id, n)) ? null : shapePrint(store, id, this.geom, this.prints);
    if (!print) {
      if (!this.made.has(id)) this.made.set(id, { ...blank(VOID.some((n) => isA(store, id, n)) ? 'void' : 'none'), cut: false });
      this.cuts.set(id, null);
      return;
    }
    const turned = (placeOf(store, id, this.geom) ?? []).slice(0, 9).map((v) => Math.round(v * 1e9) / 1e9);
    const twin = print === '?' ? '' : `${kind}|${print}|${turned.join()}`;
    const known = this.made.get(id) ?? this.twins.get(twin);
    if (known) this.made.set(id, known);
    const opts: GeomOptions = { ...closeBy(store, id, this.geom), arcLeast: ROUND, apart: true };
    const form = split ? materialForm(store, id) : null;
    const cutTwin = twin && form && `${twin}|${cutKey(store, id, productBody(store, id)?.items ?? [], form, opts)}`;
    /** 재질마다 나눈 답이 형상 없이 정해지면 적는다 */
    const told = (made: Made): boolean => {
      if (!split) return true;
      const same = cutTwin ? this.cutTwins.get(cutTwin) : undefined;
      const now = made.is.volume === undefined ? null : !form ? { why: 'none' as const } : (same ?? cutPlain(form, made));
      if (made.is.volume !== undefined && !now) return false;
      this.cuts.set(id, now);
      return true;
    };
    if (known && told(known)) return;
    const built = this.build(id, opts);
    let made = known;
    if ('why' in built) {
      made ??= { ...blank(built.why), cut: built.cut };
      this.keep(id, made, built.why === 'none' ? '' : twin);
      this.cuts.set(id, null);
      return;
    }
    const s = yield* shapeOf(built.pieces);
    const from = plus(opts.shift, this.spot(id), -1);
    made ??= { ...(yield* gaugeShape(s, kind, upOf(built.job))), cut: built.cut, box: s.box, from };
    this.keep(id, made, twin);
    if (told(made)) return;
    const cut = yield* cutMaterials(store, form!, built.job, opts, built.pieces, s, made);
    // 켜의 자리는 배치 원점에서 잰다: 원점이 다른 형상을 다시 만들어도 쓰고, 똑같은 요소끼리 나눠 쓴다
    const { stack } = cut.laid ?? {};
    if (stack) cut.laid = { ...cut.laid!, stack: moveCuts(stack, from) };
    this.cuts.set(id, cut);
    if (cutTwin) this.cutTwins.set(cutTwin, cut);
  }

  private keep(id: ExpressId, made: Made, twin: string): void {
    this.made.set(id, made);
    if (twin) this.twins.set(twin, made);
  }

  /** 배치 원점의 모형 좌표(m) */
  private spot(id: ExpressId): V3 {
    return (placeOf(this.store, id, this.geom)?.slice(9) ?? [0, 0, 0]) as V3;
  }

  /** 켜나 이름 붙은 부분의 자리(먼저 step으로 나눈 것). 가를 것이 없거나 자리를 정하지 못했으면 null */
  private seats(id: ExpressId): Seats | null {
    const laid = this.cuts.get(id)?.laid;
    if (!laid) return null;
    const { of, stack } = laid;
    if (!stack) return { parts: of };
    // 두께가 0인 막은 부피가 없어 자리를 주지 않는다
    const solid = of.flatMap((l, i) => (l.thick! > 0 ? [i] : []));
    const cuts: Cuts = 'rows' in stack ? { ...stack, rows: stack.rows.map((r) => [...solid, of.length].flatMap((i) => [r[i * 2]!, r[i * 2 + 1]!])) } : { n: stack.n, at: solid.slice(1).map((i) => stack.at[i]!) };
    return { parts: solid.map((i) => of[i]!), ...(solid.length > 1 ? { cuts } : {}) };
  }

  /** 겹친 곳을 셈할 형상을 만든다. 이름 붙은 부분이 있으면 입체마다 어느 부분인지 함께 */
  private *raise(id: ExpressId, seats: Seats | null): Generator<void, Held | null> {
    const { store } = this;
    const opts: GeomOptions = { ...closeBy(store, id, this.geom), arcLeast: ROUND, apart: true };
    const built = this.build(id, opts);
    if ('why' in built) return null;
    const from = plus(opts.shift, this.spot(id), -1);
    const form = seats && !seats.cuts && seats.parts.length > 1 ? materialForm(store, id) : null;
    const groups = form?.k === 'parts' ? aspectPieces(store, form.parts, built.pieces) : null;
    const whole = yield* shapeOf(built.pieces);
    if (!groups) return { shape: whole, from };
    const [solids, of]: [Shape['solids'], number[]] = [[], []];
    for (const [name, list] of groups)
      for (const solid of (yield* shapeOf(list)).solids) {
        solids.push(solid);
        of.push(seats!.parts.findIndex((p) => p.name === name));
      }
    return { shape: { ...whole, solids }, from, of };
  }

  /** 요소끼리 겹친 곳(57차)을 이어서 셈한다. 같은 ids·lines로 다시 부르면 잇고, ids가 비면 하던 것을 버린다. lines는 ids마다의 일람표 줄(58차) */
  overlap(ids: Uint32Array, lines?: OverlapRows, ms = STEP_MS): Measuring | ShapeOverlap {
    const end = performance.now() + ms;
    const old = this.laps;
    const same = <T>(a: ArrayLike<T> | undefined, b: ArrayLike<T> | undefined): boolean => a?.length === b?.length && Array.from(a ?? []).every((v, i) => v === b![i]);
    const alike = old && same(old.ids, ids) && same(old.lines?.rows, lines?.rows) && same(old.lines?.of, lines?.of) && same(old.lines?.names, lines?.names);
    const now = alike ? old : { ids: ids.slice(), lines, run: null, at: 0, late: false };
    this.laps = now;
    if (!now.run) {
      const left = this.step(ids, true, ms);
      if (left) {
        now.late = true;
        return { measured: left.measured / 2, of: left.of };
      }
      now.run = this.lapped(new Set(ids), now, lines && this.rowsOf(ids, lines), lines ? lines.rows.reduce((a, r) => Math.max(a, r + 1), 0) : 0);
    }
    do {
      const r = now.run.next();
      if (!r.done) continue;
      this.laps = null;
      return r.value;
    } while (performance.now() < end);
    return { measured: now.late ? (1 + now.at) / 2 : now.at, of: 1 };
  }

  /** 요소의 자리(seats)마다 든 줄. 한 요소가 여러 줄에 드는데 켜의 자리를 모르면 −1 */
  private rowsOf(ids: Uint32Array, { rows, of, names }: OverlapRows): (id: ExpressId, slot: number) => number {
    const by = new Map<ExpressId, Map<string | null, number>>();
    ids.forEach((id, i) => (by.get(id) ?? by.set(id, new Map()).get(id)!).set((of && names?.[of[i]!]) ?? null, rows[i]!));
    const slots = new Map<ExpressId, number[]>();
    const list = (id: ExpressId): number[] => {
      const own = by.get(id)!;
      const all = [...new Set(own.values())];
      return all.length === 1 ? [all[0]!] : (this.seats(id)?.parts.map((p) => own.get(p.name) ?? -1) ?? [-1]);
    };
    return (id, slot) => {
      let l = slots.get(id);
      if (!l) slots.set(id, (l = list(id)));
      return l.length === 1 ? l[0]! : (l[slot] ?? -1);
    };
  }

  private *lapped(asked: ReadonlySet<ExpressId>, note: { at: number }, rowOf: ((id: ExpressId, slot: number) => number) | undefined, most: number): Generator<void, ShapeOverlap> {
    const { store } = this;
    const up = wholeOf(store);
    const has = (id: ExpressId): boolean => this.made.get(id)?.is.volume !== undefined;
    // 부피의 합에 드는 요소만 본다: 전체와 함께 물은 부품은 합에서 빠진다
    const own = [...asked].filter((id) => has(id) && !up(id).some((w) => asked.has(w) && has(w)));
    const left = [...asked].filter((id) => !has(id) && !['none', 'void'].includes(this.made.get(id)!.why.volume!)).length;
    const spots = own.map((id) => this.spot(id));
    const zero = spots[0] ?? [0, 0, 0];
    const boxes = new Float64Array(own.length * 6);
    own.forEach((id, i) => {
      const { box, from } = this.made.get(id)!;
      const at = plus(plus(spots[i]!, zero, -1), from!);
      for (let k = 0; k < 6; k++) boxes[i * 6 + k] = box![k]! + at[k % 3]!;
    });
    const seats = own.map((id) => this.seats(id));
    const stuff = own.map((id) => materialSet(store, id));
    /** 자리의 재질들: 켜의 자리를 알면 그 켜의 것 하나, 모르면 요소에 적힌 것 모두. 재질을 모르면 null */
    const single = new Map<string, ReadonlySet<string>>();
    const mats = (i: number, slot: number): ReadonlySet<string> | null => {
      const p = seats[i]?.parts[slot];
      if (!p) return stuff[i]!;
      if (p.word && p.name === UNNAMED_LAYER) return null;
      return single.get(p.name) ?? single.set(p.name, new Set([p.name])).get(p.name)!;
    };
    const kin = (a: number, b: number, s: number, t: number): Kin => {
      const [p, q] = [mats(a, s), mats(b, t)];
      if (!p || !q) return 1;
      const shared = [...p].some((x) => q.has(x));
      return !shared ? 2 : p.size === 1 && q.size === 1 ? 0 : 1;
    };
    /** 형상 정의와 놓인 방향이 같은 요소는 형상을 나눠 쓴다(이름 붙은 부분이 있으면 재질의 짝도 같을 때만). 오래 안 쓴 것부터 버린다 */
    const held = new Map<object, Held>();
    let tris = 0;
    const laps = yield* lapVolumes(
      own.length,
      boxes,
      function* (this: QuantityBook, i: number) {
        const seat = seats[i]!;
        const key = seat && !seat.cuts ? this.cuts.get(own[i]!)! : this.made.get(own[i]!)!;
        let s = held.get(key);
        held.delete(key);
        if (!s) {
          const now = yield* this.raise(own[i]!, seat);
          if (!now) return null;
          s = now;
          tris += s.shape.tris;
        }
        held.set(key, s);
        for (const [k, v] of held) {
          if (tris <= KEEP || held.size <= 2) break;
          held.delete(k);
          tris -= v.shape.tris;
        }
        const { from, of } = s;
        return { shape: s.shape, at: plus(plus(spots[i]!, zero, -1), from), ...(seat?.cuts ? { cuts: moveCuts(seat.cuts, from, -1) } : {}), ...(of ? { of } : {}) };
      }.bind(this),
      { kin, progress: (f) => void (note.at = f), ...(rowOf ? { row: (i: number, slot: number) => rowOf(own[i]!, slot) } : {}) },
    );
    const { volume, pairs, rows, across, loose } = laps;
    const u = this.unit('volume');
    const part = (l: number): { volume: number; pairs: number } => ({ volume: Number((volume[l]! / u.toSI).toPrecision(6)), pairs: pairs[l]! });
    const kinds = { same: part(0), unsure: part(1), other: part(2) };
    const lap: ShapeOverlap = { volume: Number(Object.values(kinds).reduce((s, x) => s + x.volume, 0).toPrecision(9)), pairs: laps.count, unit: u.symbol, kinds, left };
    if (!rowOf) return lap;
    // 줄마다의 것과, 서로 다른 줄끼리의 것, 줄을 정하지 못한 것
    const all = [...Array.from({ length: most }, (_, r) => rows.get(r)), across, loose];
    const parts = all.map((x) => (x?.pairs ? Number((Math.max(0, x.volume) / u.toSI).toPrecision(6)) : 0));
    // 저마다 반올림한 것을 더해도 전체와 같게, 어긋난 끝자리는 가장 큰 것이 진다
    const big = parts.reduce((a, v, i) => (v > parts[a]! ? i : a), 0);
    parts[big] = Number((lap.volume - parts.reduce((s, v, i) => (i === big ? s : s + v), 0)).toPrecision(9));
    return { ...lap, rows: parts.slice(0, most), across: { volume: parts[most]!, pairs: across.pairs }, ...(loose.pairs ? { loose: { volume: parts[most + 1]!, pairs: loose.pairs } } : {}) };
  }

  /** 겹친 부피를 화면 쪽에서 셈할 형상들(62차). 다 셈하기 전이면 그 진행 */
  solids(ids: Uint32Array, ms = STEP_MS): Measuring | LapSolid[] {
    const left = this.step(ids, true, ms);
    if (left) return left;
    return Array.from(ids, (id): LapSolid => {
      const why = this.why(id, 'volume');
      const seats = this.seats(id);
      const s = why ? null : finish(this.raise(id, seats));
      if (!s) {
        const none = why ?? WHY.partial;
        const form = materialForm(this.store, id);
        return { why: none, solids: [], at: [0, 0, 0], ...(form?.k === 'parts' || (form?.k === 'layers' && form.layers.length > 1) ? { loose: none } : {}) };
      }
      const { loose } = this.cuts.get(id) ?? {};
      return {
        solids: s.shape.solids.map((x) => x.P),
        at: plus(plus(s.from, this.spot(id)), this.geom.shift, -1),
        ...(seats ? { parts: seats.parts.map(({ name, word, thick }) => ({ name, ...(word ? { word } : {}), ...(thick === undefined ? {} : { thick }) })) } : {}),
        ...(seats?.cuts ? { cuts: moveCuts(seats.cuts, s.from, -1) } : {}),
        ...(s.of ? { of: s.of } : {}),
        ...(loose ? { loose: CUT_WHY[loose] } : {}),
      };
    });
  }

  /**
   * 도면에 나눠 그릴 켜의 자리들(71차). 켜의 자리는 재질마다 나눌 때 정한 것이고, 두께가 있는 켜가 둘 이상인 요소만 형상을 셈한다. 다 셈하기 전이면 그 진행.
   * 같은 ids로 다시 부르면 잇는다(재질의 꼴을 다시 읽지 않는다)
   */
  layers(ids: Uint32Array, ms = STEP_MS): Measuring | (DrawnLayers | null)[] {
    const old = this.drawn;
    const now = old && old.ids.length === ids.length && old.ids.every((v, i) => v === ids[i]) ? old : { ids: ids.slice(), forms: Array.from(ids, (id) => materialForm(this.store, id)) };
    this.drawn = now;
    /** 두께가 있는 켜(두께를 읽지 못한 것도) */
    const thick = (f: MaterialForm | null): MaterialName[] => (f?.k === 'layers' ? f.layers.filter((l) => l.thick !== 0) : []);
    const left = this.step(ids.filter((_, i) => thick(now.forms[i]!).length > 1), true, ms);
    if (left) return left;
    this.drawn = null;
    return Array.from(ids, (id, i): DrawnLayers | null => {
      const form = now.forms[i]!;
      const list = form?.k === 'one' ? [form] : thick(form);
      const named = (l: readonly MaterialName[]): DrawnLayers['parts'] => l.map(({ name, word }) => ({ name, ...(word ? { word } : {}) }));
      if (list.length < 2) return list.length ? { parts: named(list) } : null;
      const loose = this.cuts.get(id)?.loose;
      const seats = this.seats(id);
      const why = this.why(id, 'volume') ?? (loose ? CUT_WHY[loose] : seats?.cuts ? undefined : CUT_WHY.side);
      if (why !== undefined) return { parts: [], why };
      const spot = plus(this.spot(id), this.geom.shift, -1);
      const cuts = moveCuts(seats!.cuts!, spot);
      if (!('rows' in cuts)) return { parts: named(seats!.parts), cuts };
      const held = finish(this.raise(id, seats));
      return held ? { parts: named(seats!.parts), cuts, solids: held.shape.solids.map((x) => x.P), at: plus(held.from, spot) } : { parts: [], why: WHY.partial };
    });
  }

  /** 파일의 모든 벽에 적힌 것과 형상(83차 — 벽 종류표). 다 셈하기 전이면 그 진행이고, 다시 부르면 잇는다. 일의 양: 벽마다 형상 한 번, 개구부가 있으면 두 번, 켜가 여럿이면 재질마다 나누기까지 */
  walls(ms = STEP_MS): Measuring | WallList {
    const { store } = this;
    const end = performance.now() + ms;
    const now = (this.walling ??= { facts: wallFacts(store), out: [], run: null });
    const { facts, out } = now;
    for (let moved = false; out.length < facts.length; moved = true) {
      if (moved && performance.now() > end) return { measured: out.length, of: facts.length };
      now.run ??= this.wallShape(facts[out.length]!);
      const r = now.run.next();
      if (r.done) out.push(r.value), (now.run = null);
    }
    this.walling = null;
    const [area, volume] = [this.unit('face'), this.unit('volume')].map(({ symbol, toSI }) => ({ symbol, toSI })) as [WallList['areaUnit'], WallList['volumeUnit']];
    return { walls: facts.map((f, i) => ({ ...f, shape: out[i]! })), curtains: idsOf(store, 'IfcCurtainWall').length, areaUnit: area, volumeUnit: volume };
  }

  /** 요소의 형상을 짓는 법(제 형상이 없으면 부품들의 것): whole이면 개구부를 뚫기 전의 것 */
  private gatherer(id: ExpressId, round = ROUND) {
    const { store } = this;
    const opts: GeomOptions = { ...closeBy(store, id, this.geom), arcLeast: round, apart: true };
    const own = productBody(store, id)?.items.length ? [id] : piecesOf(store, id).filter((p) => productBody(store, p)?.items.length);
    const gather = (whole: boolean): { pieces: Piece[]; holes: number; job?: ProductJob; why?: 'none' | 'partial' } => {
      const all = own.map((p) => this.build(p, opts, whole));
      const bad = all.find((b) => 'why' in b);
      return { pieces: all.flatMap((b) => ('why' in b ? [] : b.pieces)), holes: all.reduce((n, b) => n + ('why' in b ? 0 : b.holes), 0), job: all.flatMap((b) => ('why' in b ? [] : [b.job]))[0], ...(bad && 'why' in bad ? { why: bad.why } : {}) };
    };
    return { own, opts, gather };
  }

  /** 파일의 모든 기둥과 보에 적힌 것과 형상을 잰 것(86차 — 기둥 · 보 일람표). walls처럼 나눠 셈한다. 일의 양: 부재마다 형상 한 번, 개구부가 있으면 두 번, 축을 찾아 자르는 셈(framegauge.ts) */
  frames(ms = STEP_MS): Measuring | FrameList {
    const { store } = this;
    const end = performance.now() + ms;
    const now = (this.framing ??= { facts: frameFacts(store), out: [], run: null, twins: new Map<string, { made: FrameShape; spot: V3 }>() });
    const { facts, out } = now;
    for (let moved = false; out.length < facts.length; moved = true) {
      if (moved && performance.now() > end) return { measured: out.length, of: facts.length };
      now.run ??= this.frameOnce(facts[out.length]!, now.twins);
      const r = now.run.next();
      if (r.done) out.push(r.value), (now.run = null);
    }
    this.framing = null;
    const [area, volume] = [this.unit('face'), this.unit('volume')].map(({ symbol, toSI }) => ({ symbol, toSI })) as [FrameList['areaUnit'], FrameList['volumeUnit']];
    return { frames: facts.map((f, i) => ({ ...f, shape: out[i]! })), members: idsOf(store, 'IfcMember').length, areaUnit: area, volumeUnit: volume };
  }
  private frameOnce(fact: FrameFact, twins: Map<string, { made: FrameShape; spot: V3 }>): Generator<void, FrameShape> {
    return this.once(fact.id, String(fact.beam), twins, () => this.frameShape(fact));
  }
  /** 형상 정의와 놓인 방향이 같은 것은 한 번만 잰다: 자리만 옮긴다. also는 그 밖에 같아야 할 것 */
  private *once<T extends { at: V3 }>(id: ExpressId, also: string, twins: Map<string, { made: T; spot: V3 }>, make: () => Generator<void, T>): Generator<void, T> {
    const print = shapePrint(this.store, id, this.geom, this.prints);
    const turned = (placeOf(this.store, id, this.geom) ?? []).slice(0, 9).map((v) => Math.round(v * 1e9) / 1e9);
    const key = print && print !== '?' ? `${also}|${print}|${turned.join()}` : '';
    const spot = this.spot(id);
    const known = key ? twins.get(key) : undefined;
    if (known) return { ...known.made, at: plus(known.made.at, plus(spot, known.spot, -1)) };
    const made = yield* make();
    if (key) twins.set(key, { made, spot });
    return made;
  }

  /** 파일의 모든 바닥과 지붕과 천장에 적힌 것과 형상을 잰 것(88차 — 종류표). walls처럼 나눠 셈한다. 일의 양: 요소마다 형상 한 번, 개구부가 있으면 두 번, 두께와 넓이를 재는 셈(deckgauge.ts) */
  decks(ms = STEP_MS): Measuring | DeckList {
    const { store } = this;
    const end = performance.now() + ms;
    const now = (this.decking ??= { ...deckFacts(store), out: [], run: null, twins: new Map<string, { made: DeckShape; spot: V3 }>() });
    const { facts, out, roofs, stairs, others } = now;
    for (let moved = false; out.length < facts.length; moved = true) {
      if (moved && performance.now() > end) return { measured: out.length, of: facts.length };
      const fact = facts[out.length]!;
      const sum = fact.layers.reduce((s, l) => s + l.thick, 0);
      now.run ??= this.once(fact.id, String(sum), now.twins, () => this.deckShape(fact.id, sum));
      const r = now.run.next();
      if (!r.done) continue;
      const job = fact.layers.length > 1 && !r.value.why ? planProductJob(store, fact.id, this.geom) : null;
      const top = job ? topLayer(store, job, this.geom) : undefined;
      out.push({ ...r.value, ...(top ? { top } : {}) });
      now.run = null;
    }
    this.decking = null;
    const [area, volume] = [this.unit('face'), this.unit('volume')].map(({ symbol, toSI }) => ({ symbol, toSI })) as [DeckList['areaUnit'], DeckList['volumeUnit']];
    return { decks: facts.map((f, i) => ({ ...f, shape: out[i]! })), roofs, stairs, others, areaUnit: area, volumeUnit: volume };
  }
  private *deckShape(id: ExpressId, sum: number): Generator<void, DeckShape> {
    const none = (why: string): DeckShape => ({ why, solids: [], at: [0, 0, 0] });
    const { own, opts, gather } = this.gatherer(id);
    if (!own.length) return none(WHY.none);
    const made = gather(false);
    if (made.why || !made.job) return none(WHY[made.why ?? 'none']);
    const body = function* (pieces: readonly Piece[]): Generator<void, { shape: Shape; soups: Float64Array[]; outer?: Float64Array[]; vol?: number }> {
      const shape = yield* shapeOf(pieces);
      const sound = closed(shape) && !(yield* overlaps(shape));
      return { shape, soups: [...shape.solids, ...(shape.sheet ? [shape.sheet] : [])].map((x) => x.P), ...(sound ? { vol: shape.vol, ...(shape.solids.length > 1 ? { outer: (yield* contact(shape)).outer } : {}) } : {}) };
    };
    const net = yield* body(made.pieces);
    if (!net.shape.tris) return none(WHY.none);
    let full = net;
    if (made.holes) {
      yield;
      const all = gather(true);
      const s = all.why ? null : yield* body(all.pieces);
      if (s?.shape.tris && (s.vol !== undefined || net.vol === undefined)) full = s;
    }
    yield;
    const g = yield* gaugeDeck(full, net, sum > 0 ? sum : undefined);
    return { solids: net.soups, at: plus(opts.shift, this.geom.shift, -1), ...(net.vol === undefined ? {} : { volume: net.vol }), ...g };
  }
  /** 파일의 모든 설비에 적힌 것과, 관 · 덕트 · 보온의 형상을 잰 것(94차 — 설비 물량표). walls처럼 나눠 셈한다. 이음쇠와 기구는 형상을 만들지 않는다. 일의 양: 관마다 형상 한 번과 단면을 자르는 셈(rungauge.ts) */
  services(ms = STEP_MS): Measuring | ServiceList {
    const { store } = this;
    const end = performance.now() + ms;
    const now = (this.piping ??= { facts: serviceFacts(store), out: [], ports: portsBy(store), run: null, twins: new Map<string, { made: RunSeat; spot: V3 }>() });
    const { facts, out } = now;
    for (let moved = false; out.length < facts.length; moved = true) {
      if (moved && performance.now() > end) return { measured: out.length, of: facts.length };
      const fact = facts[out.length]!;
      if (fact.kind === 'fitting' || fact.kind === 'device') {
        out.push(undefined);
        continue;
      }
      now.run ??= this.runOnce(fact, now.ports.get(fact.id) ?? [], now.twins);
      const r = now.run.next();
      if (!r.done) continue;
      const { at, ends, ...shape } = r.value;
      out.push({ ...shape, ...(ends ? { ends: ends.map((p) => plus(p, at)) as [V3, V3] } : {}) });
      now.run = null;
    }
    this.piping = null;
    const { symbol, toSI } = this.unit('face');
    /** 흐르는 쪽이 적힌 포트의 자리(장면 좌표). 배치가 없거나 그 관의 다른 포트와 한 자리에 적었으면 어느 끝인지 말하지 않으므로 없다(121차) */
    const seated = ({ id, flows }: ServiceFact): ServiceFact['flows'] => {
      const at = new Map((now.ports.get(id) ?? []).flatMap((p) => (ref(attr(store, p, 'ObjectPlacement')) ? [[p, this.spot(p)] as const] : [])));
      const own = (port: ExpressId): V3 | undefined => ((s) => (s && ![...at].some(([p, o]) => p !== port && Math.hypot(...plus(o, s, -1)) < 1e-3) ? plus(s, this.geom.shift, -1) : undefined))(at.get(port));
      return flows!.map((x) => ((s) => (s ? { ...x, at: s } : x))(own(x.port)));
    };
    return { services: facts.map((f, i) => ({ ...f, ...(f.flows ? { flows: seated(f) } : {}), ...(out[i] ? { shape: out[i] } : {}) })), areaUnit: { symbol, toSI } };
  }
  private runOnce({ id, said }: ServiceFact, ports: readonly ExpressId[], twins: Map<string, { made: RunSeat; spot: V3 }>): Generator<void, RunSeat> {
    // 포트 둘을 이은 벡터: 셋이 넘거나 자리가 적혀 있지 않으면 쓰지 않는다
    const [a, b] = ports.length === 2 ? ports.map((p) => (ref(attr(this.store, p, 'ObjectPlacement')) ? this.spot(p) : null)) : [];
    const port = a && b ? plus(b, a, -1) : undefined;
    return this.once(id, `${port?.map((v) => v.toFixed(5)).join() ?? ''} ${said.long?.toFixed(5) ?? ''}`, twins, () => this.runShape(id, port, said.long));
  }
  private *runShape(id: ExpressId, port: V3 | undefined, long: number | undefined): Generator<void, RunSeat> {
    const none = (why: string): RunSeat => ({ why, at: [0, 0, 0] });
    const { own, opts, gather } = this.gatherer(id, TUBE);
    if (!own.length) return none(WHY.none);
    // 옆에 낸 구멍은 길이도 단면도 바꾸지 않는다
    const full = gather(true);
    const made = full.why ? gather(false) : full;
    if (made.why || !made.job) return none(WHY[made.why ?? 'none']);
    const shape = yield* shapeOf(made.pieces);
    if (!shape.tris) return none(WHY.none);
    const at = plus(opts.shift, this.geom.shift, -1);
    const disk = own[0] === id ? diskOf(this.store, id, opts) : null;
    if (disk?.bent) return { at, form: 'round', w: disk.outer, h: disk.outer, rim: Math.PI * disk.outer, ...(disk.inner ? { wall: (disk.outer - disk.inner) / 2 } : {}), long: disk.long, bent: true };
    const { world: m } = made.job;
    const turn = ([x, y, z]: Readonly<V3>): V3 => ((d) => ((l) => d.map((v) => v / l) as V3)(Math.hypot(...d) || 1))([0, 1, 2].map((k) => m[k]! * x + m[k + 4]! * y + m[k + 8]! * z) as V3);
    const swept = own[0] === id ? extrusionOf(this.store, id) : null;
    const soups = [...shape.solids, ...(shape.sheet ? [shape.sheet] : [])].map((x) => x.P);
    const vol = closed(shape) ? shape.vol : undefined;
    const hint: RunHint = { ...(port ? { port } : {}), ...(swept ? { way: turn(swept.way) } : {}), spots: ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const).map(turn), ...(long ? { long } : {}) };
    let got = yield* gaugeRun(soups, vol, hint);
    if (got?.bent) {
      // 굽은 것의 길이는 원을 나눈 만큼 짧다: 곱게 다시
      const fine = this.gatherer(id).gather(true);
      const s = fine.why ? null : yield* shapeOf(fine.pieces);
      if (s?.tris && closed(s)) got = (yield* gaugeRun(s.solids.map((x) => x.P), s.vol, hint)) ?? got;
    }
    return got ? { at, ...got } : none('단면이 고르지 않음');
  }
  private *frameShape({ id, beam }: FrameFact): Generator<void, FrameShape> {
    const none = (why: string): FrameShape => ({ why, solids: [], at: [0, 0, 0], volume: 0, gross: 0 });
    const { own, opts, gather } = this.gatherer(id);
    if (!own.length) return none(WHY.none);
    const made = gather(false);
    if (made.why || !made.job) return none(WHY[made.why ?? 'none']);
    const net = yield* shapeOf(made.pieces);
    if (!net.tris) return none(WHY.none);
    if (!closed(net)) return none(WHY.open);
    if (yield* overlaps(net)) return none(WHY.overlap);
    let whole = net;
    if (made.holes) {
      yield;
      const full = gather(true);
      const s = full.why ? null : yield* shapeOf(full.pieces);
      if (s?.tris && closed(s) && !(yield* overlaps(s))) whole = s;
    }
    yield;
    const { world: m } = made.job;
    const turn = ([x, y, z]: Readonly<V3>): V3 => ((d) => ((l) => d.map((v) => v / l) as V3)(Math.hypot(...d) || 1))([0, 1, 2].map((k) => m[k]! * x + m[k + 4]! * y + m[k + 8]! * z) as V3);
    const swept = own[0] === id ? extrusionOf(this.store, id) : null;
    const { round = 1, ...g } = yield* gaugeFrame(whole.solids.map((x) => x.P), whole.vol, beam, swept ? turn(swept.way) : undefined, ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const).map(turn));
    const profile = swept ? textAttr(this.store, swept.profile, 'ProfileName').trim() : '';
    // 부재끼리 겹친 부피를 셈할 형상은 원을 성기게 나눈다: 필릿을 128각으로 나눈 형강 스무남은 개가 만나면 겹침 셈이 몇십 배 걸린다
    let light = net;
    if (net.tris > PLAIN) {
      yield;
      const rough = this.gatherer(id, COARSE).gather(false);
      const s = rough.why ? null : yield* shapeOf(rough.pieces);
      if (s?.tris && closed(s)) light = s;
    }
    return { solids: light.solids.map((x) => x.P), at: plus(opts.shift, this.geom.shift, -1), volume: net.vol * round, gross: whole.vol * round, ...g, ...(profile ? { profile } : {}) };
  }

  /** 벽 하나의 형상과 두께의 방향, 켜를 쌓은 쪽. 제 형상이 없으면 부품들의 것 */
  private *wallShape({ id, layers }: WallFact): Generator<void, WallShape> {
    const none = (why: string): WallShape => ({ why, solids: [], at: [0, 0, 0] });
    const { own, opts, gather } = this.gatherer(id);
    if (!own.length) return none(WHY.none);
    if (own[0] === id && layers.filter((l) => l.thick > 0).length > 1) while (this.step([id], true, 0)) yield;
    const made = gather(false);
    if (made.why || !made.job) return none(WHY[made.why ?? 'none']);
    const up = upOf(made.job);
    const net = yield* shapeOf(made.pieces);
    let g = yield* gaugeShape(net, 'wall', up);
    if (g.is.volume === undefined) return none(WHY[g.why.volume ?? 'none']);
    let whole: Shape | undefined;
    if (made.holes) {
      yield;
      const full = gather(true);
      const s = full.why ? null : yield* shapeOf(full.pieces);
      const now = s && (yield* gaugeShape(s, 'wall', up));
      if (s && now?.is.volume !== undefined) (whole = s), (g = now);
    }
    const at = plus(opts.shift, this.geom.shift, -1);
    const seen = !g.bent && g.is.face !== undefined ? g.plate?.n : undefined;
    const box = g.bent || (seen && !layers.length) ? undefined : this.slim(whole ?? net, made.job, layers, seen);
    const n = box ? undefined : seen;
    const cuts = own[0] === id ? this.seats(id)?.cuts : undefined;
    const mid = plus(at, [0, 1, 2].map((k) => (net.box[k]! + net.box[k + 3]!) / 2) as V3);
    const lone = !cuts && own[0] === id && !g.bent && layers.length > 1 && layers.filter((l) => l.thick > 0).length === 1 ? layerWay(this.store, made.job, this.geom) : undefined;
    const way = cuts ? this.wayOf(moveCuts(cuts, plus(this.spot(id), this.geom.shift, -1)), mid) : lone && { p: mid, d: lone };
    return {
      solids: net.solids.map((x) => x.P),
      ...(whole ? { whole: whole.solids.map((x) => x.P) } : {}),
      at,
      ...(n || box ? { n: [...(n ?? box!)] as V3 } : {}),
      ...(g.bent ? { bent: { thick: g.thick!, ...(g.is.length === undefined ? {} : { long: g.is.length }) } } : {}),
      ...(way ? { way: cuts && this.cuts.get(id)?.laid?.either && !same(layers) ? { ...way, either: true as const } : way } : {}),
    };
  }
  /** 넓은 면으로 두께의 방향을 정하지 못한 짧은 벽과, 사이가 빈 두 장으로 된 벽: 배치의 가로 두 축으로 잰 네모를 거의 채우거나, 켜의 합과 두께가 맞거나, 입체마다 벽의 길이와 높이를 다 덮은 판이면 켜의 합과 맞는 쪽이나 얇은 쪽.
   * seen은 넓은 면이 말한 두께의 방향이다. 문과 문 사이처럼 두께보다 짧은 벽은 넓은 면이 벽의 끝이므로, 켜의 합이 다른 쪽하고만 맞으면 그쪽이 두께다(84차). 아니면 없다 */
  private slim(s: Shape, { world: m }: ProductJob, layers: WallFact['layers'], seen?: Readonly<V3>): V3 | undefined {
    const axes = [0, 4].map((k): V3 => ((l) => [m[k]! / l, m[k + 1]! / l, m[k + 2]! / l])(Math.hypot(m[k]!, m[k + 1]!, m[k + 2]!) || 1));
    const spansOf = (list: Shape['solids']): V3 => [...axes, upOf({ world: m } as ProductJob)].map((d) => {
      let [lo, hi] = [Infinity, -Infinity];
      for (const { P } of list) for (let i = 0; i < P.length; i += 3) ((v) => ((lo = Math.min(lo, v)), (hi = Math.max(hi, v))))(d[0] * P[i]! + d[1] * P[i + 1]! + d[2] * P[i + 2]!);
      return hi - lo;
    }) as V3;
    const spans = spansOf(s.solids);
    const sum = layers.reduce((t, l) => t + l.thick, 0);
    const near = [0, 1].filter((k) => Math.abs(spans[k]! - sum) < 1e-3);
    if (seen) return near.length === 1 && spans[near[0]!]! > spans[1 - near[0]!]! && Math.abs(axes[near[0]!]!.reduce((t, v, k) => t + v * seen[k]!, 0)) < 0.01 ? axes[near[0]!] : undefined;
    const thin = near.length === 1 ? near[0]! : spans[0] < spans[1] ? 0 : 1;
    const full = (vol: number, b: V3): boolean => vol >= 0.9 * b[0] * b[1] * b[2];
    const leaves = (): boolean => s.solids.length > 1 && s.solids.every((x) => ((b) => full(x.vol, b) && [1 - thin, 2].every((k) => b[k]! >= 0.8 * spans[k]!))(spansOf([x])));
    return full(s.vol, spans) || near.length === 1 || leaves() ? axes[thin] : undefined;
  }
  /** 켜의 경계(장면 좌표)에서 첫 켜 쪽에서 끝 켜 쪽으로 가는 방향. mid는 벽의 가운데 */
  private wayOf(cuts: Cuts, mid: V3): WallShape['way'] {
    if (!('rows' in cuts)) return { p: mid, d: [...cuts.n] };
    const { x, y, rows } = cuts;
    const r = rows[rows.length >> 1]!;
    const at = (i: number): V3 => [0, 1, 2].map((k) => x[k]! * r[i]! + y[k]! * r[i + 1]!) as V3;
    const [a, b] = [at(0), at(r.length - 2)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
    return { p: a.map((v, k) => (v + b[k]!) / 2) as V3, d: b.map((v, k) => (v - a[k]!) / l) as V3 };
  }

  /** 요소 가까이에 원점을 두고 항목마다 따로 만든 그물. whole이면 개구부를 뚫지 않는다(83차) */
  private build(id: ExpressId, opts: GeomOptions, whole = false): { pieces: Piece[]; job: ProductJob; cut: boolean; holes: number } | { why: 'none' | 'partial'; cut: boolean } {
    const { store } = this;
    let cut = false;
    // 화면에 보낸 그물의 기록과 섞이지 않고, 앞 요소가 먼저 겪은 경고가 가려지지 않게 요소마다 형상 기록을 비운다
    resetGeometrySession(store);
    try {
      const plan = planProductJob(store, id, opts);
      if (!plan?.items.length) return { why: 'none', cut };
      const job = whole ? { ...plan, openings: [] } : plan;
      cut = !!job.openings.length || job.items.some((x) => this.carved(x));
      const batch = buildProducts(store, [job], opts);
      const [made] = batch.products;
      if (made!.status !== 'ok') return { why: 'partial', cut };
      const from = new Map(made!.pieces.map((p) => [p.mesh, p.from ?? []]));
      return { pieces: batch.meshes.map((m) => ({ id: m.key, positions: m.positions, indices: m.indices, color: [0, 0, 0, 1], closed: m.closed, ...(m.origin ? { origin: m.origin } : {}), from: from.get(m.key) ?? [] })), job, cut, holes: job.openings.length };
    } catch {
      return { why: 'partial', cut };
    } finally {
      resetGeometrySession(store);
    }
  }

  /** 불리언으로 깎은 항목인지(사상 항목 안까지) */
  private carved(item: ExpressId, depth = 0): boolean {
    const { store } = this;
    const type = store.typeName(item);
    if (type.startsWith('IFCBOOLEAN') || type === 'IFCCSGSOLID') return true;
    if (type !== 'IFCMAPPEDITEM' || depth > 8) return false;
    const map = ref(attr(store, item, 'MappingSource'));
    const rep = map && ref(attr(store, map, 'MappedRepresentation'));
    return !!rep && refs(attr(store, rep, 'Items')).some((x) => this.carved(x, depth + 1));
  }

  private unit(key: ShapeKey): UnitInfo {
    const u = modelUnits(this.store);
    return key === 'volume' ? u.volume : key === 'length' || key === 'height' ? u.length : u.area;
  }

  /** 모형 단위의 값. 그물이 float32라 여섯 자리까지만 뜻이 있다 */
  private number(id: ExpressId, key: ShapeKey): number | undefined {
    const v = this.made.get(id)?.is[key];
    return v === undefined ? undefined : Number((v / this.unit(key).toSI).toPrecision(6));
  }

  /** 재질마다의 몫(모형 단위). 부피를 비웠거나 아직 나누지 않았으면 없다 */
  private split(id: ExpressId): MaterialSplit | undefined {
    const c = this.cuts.get(id);
    if (!c) return undefined;
    const [volume, area, length] = (['volume', 'face', 'length'] as const).map((k) => this.unit(k)) as [UnitInfo, UnitInfo, UnitInfo];
    const say = (v: number, u: UnitInfo): number => Number((v / u.toSI).toPrecision(6));
    const shares = c.shares?.map((s) => ({
      name: s.name,
      ...(s.word ? { word: true as const } : {}),
      volume: say(s.volume, volume),
      ...(Number.isFinite(s.area) ? { area: say(s.area, area) } : {}),
      ...(s.thick === undefined ? {} : { thickness: say(s.thick, length) }),
    }));
    if (shares) {
      // 자리마다 반올림한 몫을 더해도 적힌 요소의 부피와 같게, 어긋난 끝자리는 가장 큰 몫이 진다
      const big = shares.reduce((a, b) => (b.volume > a.volume ? b : a));
      big.volume = Number((this.number(id, 'volume')! - shares.reduce((t, s) => (s === big ? t : t + s.volume), 0)).toPrecision(9));
    }
    return {
      ...(shares ? { shares } : {}),
      ...(c.why ? { reason: CUT_WHY[c.why] } : {}),
      ...(c.layers === undefined ? {} : { layers: say(c.layers, length), shape: say(c.shape!, length) }),
      units: [volume.symbol, area.symbol, length.symbol],
    };
  }

  private why(id: ExpressId, key: ShapeKey): string | undefined {
    const w = this.made.get(id)?.why[key];
    return w && WHY[w];
  }

  /** 파일에 적힌 같은 뜻의 수량들 */
  matches(id: ExpressId): ShapeMatch[] {
    const { store } = this;
    const made = this.made.get(id);
    const base = BASE.find(([cls]) => isA(store, id, cls));
    if (!made || !base) return [];
    return Object.entries(base[2]).flatMap(([name, key]): ShapeMatch[] => {
      const is = made.is[key];
      if (is === undefined) return [];
      // 덧붙인 것(IfcProjectionElement)은 순부피에 들지만 형상은 따로다
      if (key === 'volume' && this.added.has(id)) return [];
      if (key === 'face' && !made.flat) return [];
      // 파일의 길이는 깎기 전의 길이다
      if (key === 'length' && (!made.square || made.cut)) return [];
      for (const set of [`Qto_${base[1]}BaseQuantities`, 'BaseQuantities']) {
        const e = propEntry(store, id, set, name);
        const u = this.unit(key);
        if (e?.norm === undefined || e.unitType !== u.type) continue;
        const scale = e.scale ?? u;
        const shape = Number((is / scale.toSI).toPrecision(6));
        // 소수 둘째 자리 아래로 반올림해 적은 작은 수는 그 반올림만큼 봐준다
        const digits = /\.(\d+)$/.exec(String(e.norm))?.[1]!.length ?? 0;
        const slack = Math.max(APART * Math.max(Math.abs(e.norm), shape), digits > 1 ? 0.5 * 10 ** -digits : 0);
        return [{ set, name, file: e.norm, shape, unit: scale.symbol, same: Math.abs(e.norm - shape) <= slack * (1 + 1e-9) }];
      }
      return [];
    });
  }

  private value(id: ExpressId, path: ShapePath): PathValue | undefined {
    if (path === 'reason') {
      const w = this.why(id, 'volume');
      return w ? { label: w } : undefined;
    }
    if (path === 'match' || path === 'differs') {
      const all = this.matches(id);
      if (path === 'match') return all.length ? { label: all.every((m) => m.same) ? 'TRUE' : 'FALSE', logical: true } : undefined;
      const off = all.filter((m) => !m.same).map((m) => `${m.name} ${withUnit(m.file)} ≠ ${withUnit(m.shape, m.unit)}`);
      return off.length ? { label: off.join(' · ') } : undefined;
    }
    const num = this.number(id, path);
    if (num === undefined) return undefined;
    const scale = this.unit(path);
    return { label: withUnit(num, scale.symbol), num, unit: scale.symbol, scale };
  }

  /** 속성 칸과 고른 요소의 합(먼저 step으로 다 셈한 것만) */
  answer(ids: ArrayLike<ExpressId>): ShapeQuantity[] {
    const asked = new Set(Array.from(ids));
    const up = wholeOf(this.store);
    return Array.from(ids, (id) => {
      const values = KEYS.map((key) => {
        const value = this.number(id, key);
        const reason = this.why(id, key);
        return { key, ...(value === undefined ? {} : { value, unit: this.unit(key).symbol, si: Number(this.made.get(id)!.is[key]!.toPrecision(6)) }), ...(reason ? { reason } : {}) };
      });
      const wholes = up(id).filter((w) => asked.has(w));
      const within = KEYS.filter((key) => wholes.some((w) => this.number(w, key) !== undefined));
      const split = this.split(id);
      return { id, values, matches: this.matches(id), ...(within.length ? { within } : {}), ...(split ? { split } : {}) };
    });
  }
}
