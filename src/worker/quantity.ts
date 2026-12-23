/**
 * 형상에서 셈한 수량(53차) — 모델 워커 쪽. 수량(Qto)이 없는 파일에서도 부피·넓이·길이를 일람표·색칠·속성 칸·CSV에서 보게 한다.
 * 무엇을 어떻게 재는지는 src/app/solidgauge.ts(간섭 셈과 같은 닫힘 판정). 여기서는 요소의 형상을 만들어 재고, 모형 단위로 바꾸고, 파일에 적힌 수량과 견준다.
 *
 * - 화면에 그린 그물(float32 · 원 12~64토막)이 아니라 요소 가까이에 원점을 두고 다시 만든 형상을 잰다. 원은 한 바퀴를 적어도 128토막으로 나눠 넓이가 0.04% 안으로 맞는다
 * - 처음 쓸 때 나눠 받고, 물은 요소만 셈하며, 잠깐씩 나눠 셈한다(step). 편집은 형상을 바꾸지 않으므로 한 번 잰 것은 문서를 닫을 때까지 쥔다
 * - 파일의 수량과 견주는 것은 뜻이 같은 것만이다(buildingSMART IFC4.3의 Qto_ 여섯 세트를 직접 읽음). 1%보다 많이 다르면 「다름」 — 어느 쪽이 맞는지는 말하지 않는다
 */
import type { EntityStore, ExpressId, Measuring, ShapeKey, ShapeMatch, ShapePath, ShapeQuantity } from '../contracts';
import type { Mesh3d } from 'opencad-viewer3d';
import { blank, gauge, type Gauge, type GaugeKind, KEYS, WHY } from '../app/solidgauge';
import { closeBy, placeOf, type Prints, shapePrint } from '../ifc/compare';
import { buildProducts, type GeomOptions, planProductJob, resetGeometrySession } from '../ifc/geom';
import { modelUnits, type PathValue, propEntry, setShapeValues, type UnitInfo, wholeOf } from '../ifc/model';
import { attr, idsOf, isA, ref, refs, withUnit } from '../ifc/model/util';

/** 원 한 바퀴의 토막(넓이가 (2π/128)²/6 = 0.04% 작다) */
const ROUND = 128;
/** 한 번에 셈하는 시간(ms) — 사이사이 다른 질의가 끼어든다 */
const STEP_MS = 200;
/** 파일의 수량과 다르다고 보는 몫 */
const APART = 0.01;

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
}

export class QuantityBook {
  private readonly made = new Map<ExpressId, Made>();
  /** 형상 정의와 놓인 방향이 같은 요소는 한 번만 잰다 */
  private readonly twins = new Map<string, Made>();
  private readonly prints: Prints = new Map();
  private busy: { id: ExpressId; twin: string; cut: boolean; run: Generator<void, Gauge> } | null = null;
  private readonly added: ReadonlySet<ExpressId>;

  constructor(
    private readonly store: EntityStore,
    private readonly geom: GeomOptions,
  ) {
    this.added = new Set(Array.from(idsOf(store, 'IfcRelProjectsElement'), (r) => ref(attr(store, r, 'RelatingElement'))));
    setShapeValues(store, { value: (id, path) => this.value(id, path), why: (id, key) => this.why(id, key) });
  }

  /** ids를 이어서 셈한다(시간이 다 되었어도 한 걸음은 나아간다). 정한 시간 안에 다 했으면 null */
  step(ids: ArrayLike<ExpressId>, ms = STEP_MS): Measuring | null {
    const end = performance.now() + ms;
    let measured = 0;
    let moved = false;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]!;
      if (!this.made.has(id)) {
        if (moved && performance.now() > end) break;
        moved = true;
        if (this.busy?.id !== id) this.start(id);
        while (this.busy) {
          const r = this.busy.run.next();
          if (r.done) this.keep(id, { ...r.value, cut: this.busy.cut }, this.busy.twin);
          else if (performance.now() > end) return { measured, of: ids.length };
        }
      }
      measured++;
    }
    return measured < ids.length ? { measured, of: ids.length } : null;
  }

  private keep(id: ExpressId, made: Made, twin = ''): void {
    this.made.set(id, made);
    if (twin) this.twins.set(twin, made);
    this.busy = null;
  }

  private start(id: ExpressId): void {
    const { store } = this;
    this.busy = null;
    const kind: GaugeKind = isA(store, id, 'IfcWall') ? 'wall' : LINE.some((n) => isA(store, id, n)) ? 'line' : '';
    if (VOID.some((n) => isA(store, id, n))) return this.keep(id, { ...blank('void'), cut: false });
    const print = shapePrint(store, id, this.geom, this.prints);
    if (!print) return this.keep(id, { ...blank('none'), cut: false });
    const turned = (placeOf(store, id, this.geom) ?? []).slice(0, 9).map((v) => Math.round(v * 1e9) / 1e9);
    const twin = print === '?' ? '' : `${kind}|${print}|${turned.join()}`;
    const known = this.twins.get(twin);
    if (known) return this.keep(id, known);
    let meshes: Mesh3d[] | null = null;
    let cut = false;
    // 화면에 보낸 그물의 기록과 섞이지 않고, 앞 요소가 먼저 겪은 경고가 가려지지 않게 요소마다 형상 기록을 비운다
    resetGeometrySession(store);
    try {
      const opts: GeomOptions = { ...closeBy(store, id, this.geom), arcLeast: ROUND, apart: true };
      const job = planProductJob(store, id, opts);
      if (!job?.items.length) return this.keep(id, { ...blank('none'), cut });
      cut = !!job.openings.length || job.items.some((x) => this.carved(x));
      const batch = buildProducts(store, [job], opts);
      if (batch.products[0]!.status === 'ok') meshes = batch.meshes.map((m) => ({ id: m.key, positions: m.positions, indices: m.indices, color: [0, 0, 0, 1], closed: m.closed, ...(m.origin ? { origin: m.origin } : {}) }));
    } catch {
      /* 만들지 못한 형상 */
    } finally {
      resetGeometrySession(store);
    }
    if (!meshes) return this.keep(id, { ...blank('partial'), cut }, twin);
    this.busy = { id, twin, cut, run: gauge(meshes, kind) };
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
      return { id, values, matches: this.matches(id), ...(within.length ? { within } : {}) };
    });
  }
}
