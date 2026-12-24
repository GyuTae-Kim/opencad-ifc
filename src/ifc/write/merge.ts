/**
 * 겹친 파일들을 처음 연 파일에 더해 IFC 하나로 저장하기(58차). 워커가 처음 쓸 때 나눠 받는다.
 *
 * 처음 연 파일의 바이트는 그대로 두고, 더하는 파일은 문장마다 번호만 옮겨 마지막 DATA 구역의 끝에 붙인다. 바뀌는 것과 그 근거
 * (직접 읽은 것: buildingSMART가 공개한 EXPRESS 세 판, IFC4.3 문서의 IfcProject·IfcGeometricRepresentationContext 쪽. 「정함」은 스스로 정한 것):
 * - 프로젝트: 규칙 IfcSingleProjectInstance가 하나만 두게 한다. 더하는 파일의 IfcProject를 빼고 그것을 RelatingObject·RelatingContext로 가리키던
 *   관계는 처음 연 파일의 것을 가리킨다. 대지·건물·층은 나란히 둔다. 사용자가 켜면 층은 이름과 높이가 같은 것끼리(60차), 건물과 대지는
 *   이름과 자리가 같은 것끼리(63차), 그리고 사용자가 짝지은 대로(61차) 묶는다(storeys.ts). 묶은 층의 배치에 놓였던 것은 남는 층의 배치로 부모를 바꾸고, 두 배치가 다르면 그 차이를 자리에 곱해 제자리에 둔다.
 *   대상 목록에 프로젝트가 든 관계(속성·분류)에서는 프로젝트만 빼고, 남는 대상이 없으면 그 관계와 거기에만 쓰인 것을 뺀다
 * - 형상 문맥: 3차원과 2차원이 하나씩까지다. ContextType과 차원이 같으면 처음 연 파일의 것을 쓰고, 하위 문맥은 이름·보는 방향·축척까지 같을 때 그렇게 한다.
 *   없는 문맥만 처음 연 파일의 프로젝트에 더한다. 진북은 처음 연 파일의 것이고, 문맥 하나에 하나까지인 지도 변환(HasCoordinateOperation [0:1])은 뺀다
 * - 자리: 맞춘 자리 T와 두 파일의 WorldCoordinateSystem(A·B)에서 S = A⁻¹·T·B를 셈해, 부모가 없는 IfcLocalPlacement의 RelativePlacement 앞에 곱한다.
 *   형상의 좌표는 다시 쓰지 않는다. 배치 하나는 IFC2X3에서 제품 하나만 놓으므로(PlacesObject [1:1]) 부모 배치를 새로 끼우지 않는다.
 *   격자 배치는 격자를 따라가고, 부모 없는 선형 배치는 곡선이 어디서 놓이는지 정해지지 않아 합치지 않는다
 * - 단위: 전역 단위는 프로젝트의 UnitsInContext뿐이다. 길이가 다르면 형상·값의 모든 길이를 처음 연 파일의 단위로 바꿔 적는다(59차 — lengths.ts). 속성과 수량의 길이도
 *   값을 바꾼다(정함 — Unit 칸을 읽지 않는 프로그램에서도 틀린 값이 되지 않고, 칸이 없는 표·값 목록과 한 가지로 다룬다). 단가에 곱하는 수량만 값을 두고 단위를 적는다.
 *   다른 종류가 다르면 그 단위로 적힌 값을 찾아, Unit 칸이 있는 속성과 수량에는 그 파일의 단위를 따로 적고 칸이 없으면 합치지 않는다
 * - GlobalId와 IfcApplication·IfcPropertyEnumeration의 이름은 파일에 하나뿐이어야 한다(UNIQUE). 겹친 GlobalId는 더하는 파일 것을 새로 짓고,
 *   내용이 같은 프로그램·값 목록은 처음 연 파일의 것을 쓴다. 이름과 내용이 모두 같은 재질·분류·도면층은 사용자가 켜면 그렇게 한다(65차 — same.ts)
 * - 문자열·주석·이진값 안의 #은 건드리지 않는다. 이스케이프 없이 적은 8비트 글은 그 파일의 글자표로 풀어 \X2\로 다시 적는다(두 글자표가 섞이면 읽을 수 없다)
 * 확신할 수 없으면 더하지 않고 까닭(MergeStop)을 준다
 */
import type { AttrType, ExpressId, MergeBase, MergeContext, MergedFile, MergeFaces, MergeNote, MergePart, MergePlace, MergeRank, MergeSheet, MergeStep, MergeStop, MergeUnit } from '../../contracts';
import { identity, invert, isIdentity, mul, transformPoint, type M4 } from '../../kernel/math';
import { decodeStepString, StepFile, StepTyped, type StepValue } from '../../kernel/part21';
import { contextWcs, modelContext } from '../geom/context';
import { placementMatrix } from '../geom/placement';
import { measureUnitType, modelUnits, siSymbol } from '../model/units';
import { attr, numOf, ref, refs, str } from '../model/util';
import type { IfcStore } from '../parse/store';
import { ifcRawDecoder } from '../parse/text';
import type { Writer } from '.';
import { encodeStepString, formatReal, refListRaw, strRaw } from './encode';
import { newGuid } from './guid';
import { Lengths, scaleOf, statesLength } from './lengths';
import { bytesToRaw } from './raw';
import { joinSames, sameIds, samesOf, type Tails } from './same';
import { dataInsertAt, newlineOf, skipComment, skipString } from './scan';
import { splice } from './splice';
import { CLASS, joinPlaces, liftPlaces, placesOf, RANKS, shiftNotes } from './storeys';
import { danglingRefs } from './validate';
import { zipEntryName, zipStored } from './zip';

const ID_LIMIT = 0xffffffff;
const ANGLE = 'PLANEANGLEUNIT';
const LENGTH = 'LENGTHUNIT';
/** 다른 스키마 이름(시안 판)은 가장 가까운 표로 읽은 것이라, 어느 자리가 길이인지 믿을 수 없다 */
const RELEASED = /^(IFC2X3|IFC4|IFC4X3)(_(TC|ADD)\d+)*$/;

export function mergeStep(store: IfcStore, writer: Writer, step: MergeStep): MergeBase | MergePart | MergeFaces | Promise<MergedFile> {
  if (step.do === 'base') return mergeBase(store, step.join ?? [], !!step.same);
  if (step.do === 'part') return mergePart(store, step);
  if (step.do === 'faces') return facesOf(store);
  return mergeFile(store, writer, step.base, step.blobs, step.zip);
}

// ───────────────────────── 처음 연 파일 ─────────────────────────

/** 온전히 읽은 파일인지. 못 읽은 문장이 있으면 무엇이 빠지는지 알 수 없다 */
function sound({ file, truncated }: IfcStore): MergeStop[] {
  return truncated || file.skipped || dataInsertAt(file.bytes) < 0 ? [{ code: 'broken', n: file.skipped }] : [];
}

const schemaOf = (store: IfcStore): string => store.header.schemas.map((s) => s.replace(/\{.*/, '').trim().toUpperCase()).join(', ');

function unitsOf(store: IfcStore): MergeUnit[] {
  return [...modelUnits(store).byType].map(([kind, { type, symbol, toSI, offset, id }]) => ({ kind, type, symbol, toSI, offset: offset ?? 0, stated: kind === LENGTH ? statesLength(store) : id > 0 }));
}

/** 형상 문맥들. of를 주면 그것만(프로젝트에 적힌 것). by는 길이에 곱할 배율 */
function contextsOf(store: IfcStore, of?: readonly ExpressId[], by = 1): MergeContext[] {
  const [low, isSub] = [(v: StepValue | undefined): string => str(v).trim().toLowerCase(), 'IFCGEOMETRICREPRESENTATIONSUBCONTEXT'];
  const subs = new Map<ExpressId, [string, ExpressId][]>();
  for (const id of store.idsOf(isSub)) {
    const parent = ref(attr(store, id, 'ParentContext'));
    const key = JSON.stringify(['ContextIdentifier', 'ContextType', 'TargetScale', 'TargetView', 'UserDefinedTargetView'].map((a) => (a === 'TargetView' ? attr(store, id, a) : a === 'TargetScale' ? numOf(attr(store, id, a)) : low(attr(store, id, a)))));
    (subs.get(parent) ?? subs.set(parent, []).get(parent)!).push([key, id]);
  }
  return [...(of ?? store.idsOf('IFCREPRESENTATIONCONTEXT', true))]
    .filter((id) => store.has(id) && !store.isA(id, isSub))
    .map((id) => {
      const dim = numOf(attr(store, id, 'CoordinateSpaceDimension'));
      return { id, key: `${low(attr(store, id, 'ContextType'))}|${dim}`, flat: dim === 2, wcs: Array.from(rescaled(contextWcs(store, id) ?? identity(), by)), subs: subs.get(id) ?? [] };
    });
}

/** 문맥이 무엇인지 말하는 글(번호·좌표계·정밀도·진북은 빼고) */
function contextNames(store: IfcStore): (id: ExpressId) => string | undefined {
  const all = new Map<ExpressId, string>();
  for (const c of contextsOf(store)) {
    all.set(c.id, `<context ${c.key}>`);
    for (const [key, id] of c.subs) all.set(id, `<context ${c.key} ${key}>`);
  }
  return (id) => all.get(id);
}

/** 옮김만 by배 한 행렬 */
const rescaled = (m: M4, by: number): M4 => m.map((v, i) => (i > 11 && i < 15 ? v * by : v));

/** 파일에 하나뿐이어야 하는 것들의 내용. by는 길이에 곱할 배율 */
function twinsOf(store: IfcStore, by = 1): [string, ExpressId][] {
  const out: [string, ExpressId][] = [];
  // IfcApplication(ApplicationDeveloper, Version, ApplicationFullName, ApplicationIdentifier)
  for (const id of store.idsOf('IFCAPPLICATION')) out.push([JSON.stringify(store.get(id)!.args.slice(1)), id]);
  // IfcPropertyEnumeration(Name, EnumerationValues, Unit) — 단위를 따로 적은 것은 견주지 않는다
  const said = (v: StepValue): unknown => (Array.isArray(v) ? v.map(said) : v instanceof StepTyped && measureUnitType(v.type) === LENGTH && typeof v.value === 'number' ? [v.type, Number((v.value * by).toPrecision(12))] : v);
  for (const id of store.idsOf('IFCPROPERTYENUMERATION')) if (!ref(attr(store, id, 'Unit'))) out.push([JSON.stringify(store.get(id)!.args.map(said)), id]);
  return out;
}

function mergeBase(store: IfcStore, join: readonly MergeRank[], same: boolean): MergeBase {
  const stops = sound(store);
  const projects = store.idsOf('IFCPROJECT');
  if (projects.length !== 1) stops.push({ code: 'project', n: projects.length });
  const project = projects[0] ?? 0;
  // 없는 번호를 가리키는 참조가 더한 파일의 개체에 걸리지 않게, 참조로만 적힌 번호보다도 뒤에서 시작한다
  let [top, missing] = [store.maxId, 0];
  const see = (r: number): void => {
    if (r > top) top = r;
    if (!store.has(r)) missing++;
  };
  const ids = store.file.allIds();
  for (let q = 0; q < ids.length; q++) {
    store.forEachRef(ids[q]!, see);
    if (store.file.slot(ids[q]!) !== q && !stops.some((s) => s.code === 'twice')) stops.push({ code: 'twice', detail: `#${ids[q]!}` });
  }
  const guids: string[] = [];
  for (const id of store.idsOf('IFCROOT', true)) guids.push(store.guid(id) ?? '');
  return {
    stops,
    schema: schemaOf(store),
    project,
    next: top + 1,
    newline: newlineOf(store.file.bytes),
    guids: [guids.join('\n')],
    units: unitsOf(store),
    contexts: contextsOf(store, refs(attr(store, project, 'RepresentationContexts'))),
    twins: twinsOf(store),
    entities: store.count,
    missing,
    added: [],
    ...(stops.length ? {} : join.length ? { join, places: ownPlaces(store, join) } : { free: ownPlaces(store, []).filter((s) => !s.hall) }),
    ...(same && !stops.length ? { same: samesOf(store, contextNames(store)), sheets: [] } : {}),
  };
}
/** 그 파일의 모형 좌표로 본 층·건물·대지 */
const ownPlaces = (store: IfcStore, join: readonly MergeRank[]): MergePlace[] => placesOf(store, join, { S: identity(), model: contextWcs(store, modelContext(store)) ?? identity(), by: 1, k: modelUnits(store).toMetre, ground: 0, file: '' });
/** 다음 판에서도 알아볼 사실들. 옮겨 겹친 자리와는 상관없다 */
function facesOf(store: IfcStore): MergeFaces {
  const guid = (id: ExpressId | undefined): string => (id && store.guid(id)) || '';
  return { project: guid(store.idsOf('IFCPROJECT')[0]), faces: ownPlaces(store, RANKS).map(({ rank, id, label, z, spot, houseName }) => ({ rank, id, guid: guid(id), name: label, at: [...(spot ?? []), z], house: houseName })) };
}

// ───────────────────────── 더할 파일 ─────────────────────────

const near = (a: number, b: number, rel: number): boolean => Math.abs(a - b) <= rel * Math.abs(b);
const sameUnit = (a: MergeUnit | undefined, b: MergeUnit | undefined): boolean => a === b || (!!a && !!b && a.type === b.type && near(a.toSI, b.toSI, 1e-9) && Math.abs(a.offset - b.offset) < 1e-9);
/** 옮김은 파일 단위로 slack, 돌림은 1e-12까지 같은 것으로 본다 */
const sameMatrix = (a: M4, b: M4, slack: number, flat: boolean): boolean => a.every((v, i) => (flat && (i === 14 || i === 2 || i === 6 || i > 7) && i !== 12 && i !== 13) || Math.abs(v - b[i]!) <= (i > 11 ? slack : 1e-12));

/** 길이가 들었지만 SI 기호를 정해 두지 않은 종류(적지 않으면 읽지도 않는다) */
const UNSAID = ['WARPINGMOMENTUNIT', 'MODULUSOFROTATIONALSUBGRADEREACTIONUNIT', 'IONCONCENTRATIONUNIT'];

/** 단가와 곱해 금액을 내는 길이 수량(IfcCostItem은 CostValues의 합에 CostQuantities의 합을 곱한다 — IFC4.3 문서). 단가가 무엇의 값인지 따로 적지 않았으면 값을 바꿀 때 금액이 달라진다 */
function* pricedLengths(store: IfcStore): Generator<ExpressId> {
  const seen = new Set<ExpressId>();
  const stack = [['IFCCOSTITEM', 'CostQuantities'], ['IFCCONSTRUCTIONRESOURCE', 'BaseQuantity']].flatMap(([cls, name]) => [...store.idsOf(cls!, true)].flatMap((id) => refs(attr(store, id, name!))));
  for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (store.isA(id, 'IFCQUANTITYLENGTH')) yield id;
    else if (store.isA(id, 'IFCPHYSICALCOMPLEXQUANTITY')) for (const part of refs(attr(store, id, 'HasQuantities'))) stack.push(part);
  }
}

/** 글을 조각들에 모은다(전체를 문자열 하나로 잇지 않는다) */
class Sink {
  readonly chunks: Uint8Array[] = [];
  private buf = new Uint8Array(1 << 16);
  private n = 0;

  private room(k: number): void {
    if (this.n + k <= this.buf.length) return;
    this.flush();
    this.buf = new Uint8Array(Math.max(1 << 20, k));
  }
  flush(): void {
    if (this.n) this.chunks.push(this.buf.subarray(0, this.n));
    this.buf = this.buf.subarray(this.n);
    this.n = 0;
  }
  bytes(b: Uint8Array, s: number, e: number): void {
    if (e <= s) return;
    this.room(e - s);
    this.buf.set(b.subarray(s, e), this.n);
    this.n += e - s;
  }
  /** 모은 것을 하나로 */
  all(): Uint8Array {
    this.flush();
    const whole = new Uint8Array(this.chunks.reduce((n, c) => n + c.length, 0));
    let at = 0;
    for (const c of this.chunks) {
      whole.set(c, at);
      at += c.length;
    }
    return whole;
  }
  /** ASCII */
  text(t: string): void {
    this.room(t.length);
    for (let i = 0; i < t.length; i++) this.buf[this.n++] = t.charCodeAt(i);
  }
}

/** 새 번호를 다 정한 뒤에 짓는 글 */
type Later = () => string;

function mergePart(store: IfcStore, { base, seat, write, file = `${base.next}`, picks = [] }: MergeStep & { do: 'part' }): MergePart {
  const f = store.file;
  const ids = f.allIds();
  const stops = sound(store);
  const notes: MergeNote[] = [];
  const stop = (code: MergeStop['code'], more: Omit<MergeStop, 'code'> = {}): void => void (stops.some((x) => x.code === code && x.detail === more.detail) || stops.push({ code, ...more }));
  const note = (code: MergeNote['code'], n: number, more: Omit<MergeNote, 'code' | 'n'> = {}): void => void (n && notes.push({ code, n, ...more }));
  const done = (): MergePart => ({ stops, notes: [], base });

  const schema = schemaOf(store);
  if (schema !== base.schema) stop('schema', { detail: `${base.schema} · ${schema}` });
  const projects = store.idsOf('IFCPROJECT');
  if (projects.length !== 1) stop('project', { n: projects.length });
  const own = new Map(unitsOf(store).map((u) => [u.kind, u]));
  const theirs = new Map(base.units.map((u) => [u.kind, u]));
  const [metre, wanted] = [own.get(LENGTH)!, theirs.get(LENGTH)!];
  const scale = near(metre.toSI, wanted.toSI, 1e-12) ? null : scaleOf(metre.toSI, wanted.toSI);
  const differ = { detail: `${wanted.symbol} · ${metre.symbol}` };
  if (scale && !(metre.stated && wanted.stated)) {
    stop('length', differ);
    stop('metre');
  }
  if (scale && !RELEASED.test(schema)) {
    stop('length', differ);
    stop('draft');
  }
  if (stops.length) return done();

  // ── 가리킴 ──
  const project = projects[0]!;
  /** 자리마다 가리키는 수 */
  const uses = new Uint32Array(ids.length);
  const gone = new Uint8Array(ids.length);
  /** 앞에 담은 것으로 갈음하는 번호 */
  const alias = new Map<ExpressId, ExpressId>([[project, base.project]]);
  /** 없는 번호 → 여전히 없을 새 번호 */
  const lost = new Map<number, number>();
  const held: [ExpressId, number][] = [];
  /** 층·건물·대지를 묶을 때, 그것마다 가리키는 [개체, 인자 자리]들 */
  const links = new Map<ExpressId, [ExpressId, number][]>((base.join ?? []).flatMap((rank) => Array.from(store.idsOf(CLASS[rank]), (id): [ExpressId, []] => [id, []])));
  /** 하나로 할 수 있는 재질·분류·도면층과 그 조각마다도 */
  const tied = new Map<ExpressId, [ExpressId, number][]>((base.same ? sameIds(store) : []).map((id) => [id, []]));
  let missing = 0;
  for (let q = 0; q < ids.length; q++) {
    const id = ids[q]!;
    if (f.slot(id) !== q) {
      stop('twice', { detail: `#${id}` });
      return done();
    }
    f.forEachRef(id, (r, arg) => {
      const t = f.slot(r);
      if (t < 0) {
        lost.set(r, 0);
        missing++;
      } else uses[t]!++;
      if (r === project) held.push([id, arg]);
      if (links.size) links.get(r)?.push([id, arg]);
      if (tied.size) tied.get(r)?.push([id, arg]);
    });
  }
  const keep = new Set<ExpressId>();
  const hold = (id: ExpressId): void => void uses[f.slot(id)]!++;
  const live = (id: ExpressId): boolean => !gone[f.slot(id)];
  /** 재질·분류를 하나로 하는 동안에만: 그것을 설명하느라 가리키는 관계들. 설명만 남으면 아무도 쓰지 않는 것이다 */
  let tails: Tails | undefined;
  /** 대상 하나가 빠져 목록을 다시 적을 관계 → 인자 자리 */
  const thin = new Map<ExpressId, number>();
  const spoken = (id: ExpressId): number => tails?.get(id)?.filter(({ rel }) => live(rel)).length ?? 0;
  /** 빼고, 그것만 가리키던 것도 이어서 뺀다(다른 요소가 될 수 있는 것은 두고) */
  const cut = (first: ExpressId): void => {
    const stack = [first];
    for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
      const q = f.slot(id);
      if (gone[q]) continue;
      gone[q] = 1;
      for (const { rel, arg } of tails?.get(id) ?? []) {
        if (Array.isArray(store.attr(rel, arg))) thin.set(rel, arg);
        else stack.push(rel);
      }
      f.forEachRef(id, (r) => {
        const t = f.slot(r);
        if (t < 0) missing--;
        else if (--uses[t]! === spoken(r) && !gone[t] && !keep.has(r) && !alias.has(r) && !store.isA(r, 'IFCOBJECTDEFINITION')) stack.push(r);
      });
    }
  };
  const release = (id: ExpressId): void => {
    if (f.slot(id) >= 0 && !--uses[f.slot(id)]!) cut(id);
  };
  /** 고칠 인자: 번호 → 인자 자리 → 새 원문 */
  const edits = new Map<ExpressId, Map<number, Later>>();
  const edit = (id: ExpressId, arg: number, text: Later): void => void (edits.get(id) ?? edits.set(id, new Map()).get(id)!).set(arg, text);
  const extra: Later[] = [];
  const make = (text: Later): Later => {
    const k = extra.push(text) - 1;
    return () => `#${base.next + kept + k}`;
  };
  let kept = 0;
  const at = new Float64Array(ids.length);
  /** 그 번호의 새 번호 */
  const moved = (r: number): number => {
    const other = alias.get(r);
    if (other !== undefined) return other;
    const q = f.slot(r);
    if (q >= 0 && gone[q]) throw new Error(`뺀 엔터티 #${r}를 가리키는 곳이 남아 합치지 못했습니다.`);
    return q < 0 ? lost.get(r)! : at[q]!;
  };
  const raw = (id: ExpressId): Later => () => `#${moved(id)}`;

  // ── 프로젝트 ──
  const defs = (id: ExpressId) => store.schema.table.attrs[store.type(id)] ?? [];
  const idle: ExpressId[] = [];
  for (const [id, arg] of held) {
    const def = defs(id)[arg];
    if (def?.name === 'RelatingObject' || def?.name === 'RelatingContext') continue;
    if (!def || !('of' in def.type) || !store.isA(id, 'IFCRELATIONSHIP')) stop('projectUse', { detail: store.typeName(id) });
    else {
      const left = refs(attr(store, id, def.name)).filter((r) => r !== project);
      if (left.length) edit(id, arg, () => refListRaw(left.map(moved)));
      else idle.push(id);
    }
  }

  // ── 형상 문맥과 옮길 행렬 ──
  const contexts = base.contexts.map((c) => ({ ...c, subs: [...c.subs] }));
  /** 새 번호를 정한 뒤 옮겨 적을 문맥 */
  const fresh: MergeContext[] = [];
  const freshSubs: [string, ExpressId][] = [];
  const k = wanted.toSI;
  const by = scale?.by ?? 1;
  // 측량 좌표(mm로 1e10)를 곱하고 빼면 1 nm쯤은 남는다
  const slack = 1e-7 / k;
  // 1 nm까지 적는다(셈의 끝자리가 붙은 0.30000000000000004가 되지 않게)
  const digits = Math.max(0, 9 + Math.round(Math.log10(k)));
  const T = Float64Array.of(seat.c, seat.s, 0, 0, -seat.s, seat.c, 0, 0, 0, 0, 1, 0, seat.at[0] / k, seat.at[1] / k, seat.at[2] / k, 1);
  // 아무도 쓰지 않는 문맥은 떠도는 채로 둔다
  const found = contextsOf(store, undefined, by).filter((c) => uses[f.slot(c.id)]).sort((a, b) => Number(a.flat) - Number(b.flat));
  let S: M4 = T;
  /** 이 파일의 형상 문맥의 좌표계 */
  let W0: M4 = identity();
  for (const [i, c] of found.entries()) {
    // 이 파일에 같은 문맥이 둘이면 둘 다 둔다
    const to = contexts.slice(0, base.contexts.length).find((x) => x.key === c.key);
    const W = Float64Array.from(c.wcs);
    const s = mul(invert(to ? Float64Array.from(to.wcs) : W)!, mul(T, W));
    if (!i) [S, W0] = [s, W];
    else if (!sameMatrix(S, s, slack, c.flat)) stop('wcs');
    if (!to) {
      keep.add(c.id);
      fresh.push(c);
      contexts.push({ ...c, subs: [] });
    } else {
      alias.set(c.id, to.id);
      for (const sub of c.subs) {
        const same = to.subs.find(([key]) => key === sub[0]);
        if (same) alias.set(sub[1], same[1]);
        else {
          freshSubs.push(sub);
          to.subs.push(sub);
        }
      }
    }
  }
  const known = new Map(base.twins);
  const twinned = twinsOf(store, by);
  for (const [key, id] of twinned) {
    const same = known.get(key);
    if (same) alias.set(id, same);
  }
  if (stops.length) return done();

  // ── 같은 층·건물·대지 ──
  const placesHere = (join: readonly MergeRank[]): MergePlace[] => placesOf(store, join, { S, model: mul(T, rescaled(contextWcs(store, modelContext(store)) ?? identity(), by)), by, k, ground: seat.at[2], file });
  const mineHere = placesHere(base.join ?? []);
  const joined = base.places && joinPlaces(store, base.join!, base.places, mineHere, links, picks, { k, symbol: wanted.symbol, ground: seat.at[2] });
  /** 층이 모두 빠져 비는 관계 */
  const bare: ExpressId[] = [];
  if (joined) {
    notes.push(...joined.notes);
    for (const [id, [, to]] of joined.pairs) alias.set(id, to.id);
    for (const [id, rise] of joined.rises) if (rise !== undefined) edit(id, store.schema.attrIndex(store.type(id), 'Elevation'), () => formatReal(Number((rise / k).toFixed(digits))));
    for (const [id, [arg, out]] of joined.leave) {
      const left = refs(attr(store, id, defs(id)[arg]!.name)).filter((r) => r !== project && !out.has(r));
      if (left.length) edit(id, arg, () => refListRaw(left.map(moved)));
      else bare.push(id);
    }
  }

  // 이 파일의 단위들은 속성에 따로 적을 수 있으므로 끝까지 쥔다
  const assigned = [...store.idsOf('IFCUNITASSIGNMENT')].flatMap((id) => refs(attr(store, id, 'Units'))).filter((id) => store.has(id));
  assigned.forEach(hold);
  const maps = store.idsOf('IFCCOORDINATEOPERATION', true);
  for (const id of [...maps, ...alias.keys(), ...idle, ...bare]) cut(id);
  // 프로젝트가 단위를 적지 않은 파일에서는 앱이 떠도는 단위 배정을 읽는다. 합친 파일에 남으면 처음 연 파일의 것이 된다
  for (const id of store.idsOf('IFCUNITASSIGNMENT')) if (!uses[f.slot(id)]) cut(id);
  const same = base.same && merged();
  note('project', idle.length);
  note('context', fresh.length);
  note('map', maps.length);

  // ── 단위 ──
  const kinds = [...new Set([...own.keys(), ...theirs.keys(), ...UNSAID])].filter((kind) => kind !== LENGTH);
  const other = (kind: string): boolean => !sameUnit(own.get(kind), theirs.get(kind));
  /** 길이가 든 종류를 한쪽만 적었으면 읽는 프로그램이 길이 단위를 따라 읽을 수 있다 */
  const loose = (kind: string): boolean => !!scale && !theirs.get(kind)?.stated && (/(^|[^a-z])m(?![a-z])/i.test(siSymbol(kind)) || UNSAID.includes(kind));
  const odd = new Set(kinds.filter((kind) => other(kind) || (own.get(kind)?.stated && loose(kind))));
  const mine = modelUnits(store).byType;
  /** 값을 두고 제 단위를 적을 길이 수량 */
  const priced = new Set<ExpressId>();
  let told = 0;
  const tell = (id: ExpressId, at: number, unit: ExpressId): void => {
    edit(id, at, raw(unit));
    hold(unit);
    told++;
  };
  if (scale)
    for (const id of pricedLengths(store)) {
      if (gone[f.slot(id)] || ref(attr(store, id, 'Unit'))) continue;
      priced.add(id);
      tell(id, store.schema.attrIndex(store.type(id), 'Unit'), mine.get(LENGTH)!.id);
    }
  if (odd.size) {
    const bad = new Set<string>();
    for (const [id, unit, kinds] of unitUses(store, odd)) {
      if (gone[f.slot(id)]) continue;
      const u = kinds.size === 1 && unit >= 0 ? mine.get([...kinds][0]!)?.id : 0;
      if (u) tell(id, unit, u);
      else for (const kind of kinds) if (other(kind)) bad.add(kind);
    }
    const name = (u: MergeUnit | undefined, kind: string): string => u?.symbol || kind;
    if (bad.size) stop('unit', { detail: [...bad].map((kind) => `${name(theirs.get(kind), kind)} · ${name(own.get(kind), kind)}`).join(', ') });
  }
  note('unit', told);
  const silent = new Set(kinds.filter((kind) => !odd.has(kind) && !own.get(kind)?.stated && loose(kind)));
  if (silent.size) note('silent', [...unitUses(store, silent)].filter(([id]) => !gone[f.slot(id)]).length);
  assigned.forEach(release);

  // ── 자리 ──
  if (joined) {
    const n = rebase();
    note('groupSeat', n.hall, { on: 'hall' });
    note('groupSeat', n.storey);
  }
  /** 옮긴 자리를 배치로 받은 건물 → 그 배치 */
  const settled = new Map<ExpressId, Later>();
  /** 이 파일에서 남는 층들과, 묶을 때는 건물·대지까지 */
  let rest = joined?.rest ?? mineHere;
  if (Math.abs(T[14]!) > slack) lift();
  notes.push(...shiftNotes(base.places ?? base.free!, mineHere, [...(joined?.before ?? base.free!), ...(joined ? rest : rest.filter((s) => !s.hall))], { k, symbol: wanted.symbol }));
  if (!(isIdentity(S.map((v, i) => (i > 11 && i < 15 ? 0 : v))) && Math.hypot(S[12]!, S[13]!, S[14]!) <= slack)) {
    const wrong = seatIn(store, S);
    if (wrong) stop(wrong);
    else note('moved', place());
  }
  if (stops.length) return done();

  /** 이름과 내용이 모두 같은 재질·분류·도면층은 앞 파일의 것을 쓴다(65차) */
  function merged(): { fresh: MergeBase['same'] & object; sheets: (() => MergeSheet)[]; late: Map<ExpressId, MergeSheet> } {
    const SHEET = 'IFCPRESENTATIONLAYERASSIGNMENT';
    const at = store.schema.attrIndex(store.schema.code(SHEET), 'AssignedItems');
    const one = joinSames(store, `~${base.next}`, base.same!, tied, live, contextNames(store));
    tails = one.tails;
    for (const [id, to] of one.pairs) alias.set(id, to.id);
    /** 앞 파일의 도면층에 더할 이 파일의 항목들 */
    const more = new Map<ExpressId, ExpressId[]>();
    for (const [id, to] of one.pairs) {
      if (!store.isA(id, SHEET)) continue;
      const items = refs(store.attr(id, at));
      for (const r of items) {
        if (store.has(r)) hold(r);
        else missing++;
      }
      more.set(to.id, (more.get(to.id) ?? []).concat(items));
    }
    for (const id of one.pairs.keys()) cut(id);
    // 설명하는 관계가 여럿을 한 번에 가리키면 빠진 것만 목록에서 뺀다
    const left = (items: readonly ExpressId[]): ExpressId[] => items.filter((r) => !store.has(r) || live(r)).map(moved);
    const thinned = new Set<ExpressId>();
    for (const [rel, arg] of thin) {
      // 빼는 동안 다시 줄면 뒤에 또 온다
      thin.delete(rel);
      const list = refs(store.attr(rel, arg));
      if (!live(rel)) continue;
      if (!list.some((r) => store.has(r) && live(r))) cut(rel);
      else if (!store.isA(rel, SHEET)) {
        thinned.add(rel);
        edit(rel, arg, () => refListRaw(left(list)));
      }
    }
    // 집합에 같은 것을 두 번 적지 않는다
    for (const id of one.pairs.keys())
      for (const [from, arg] of tied.get(id)!) {
        if (!live(from) || defs(from)[arg]?.type.k !== 'set' || thinned.has(from)) continue;
        thinned.add(from);
        const list = refs(store.attr(from, arg));
        edit(from, arg, () => refListRaw([...new Set(list.map(moved))]));
      }
    tails = undefined;
    notes.push(...one.notes());
    const late = new Map<ExpressId, MergeSheet>();
    for (const id of store.idsOf(SHEET, true)) if (live(id)) late.set(id, { id, lots: [refs(store.attr(id, at))] });
    const known = new Map(base.sheets!.map((s) => [s.id, s]));
    for (const id of more.keys()) if (!known.has(id)) known.set(id, { id, lots: [] });
    return {
      fresh: one.fresh.filter((s) => live(s.id)),
      late,
      sheets: [...[...known.values()].map((s) => () => (more.has(s.id) ? { ...s, lots: [...s.lots, left(more.get(s.id)!)] } : s)), ...[...late.values()].map((s) => () => Object.assign(s, { id: moved(s.id), lots: [left(s.lots[0]!)] }))],
    };
  }

  /** 배치의 RelativePlacement 앞에 M을 곱한 새 축. 같은 축을 함께 쓰던 배치들은 새 축도 함께 쓴다 */
  function axes(by0: M4): (rel: ExpressId) => Later {
    const list = (v: readonly number[], to: number): string => `(${v.map((x) => formatReal(Number(x.toFixed(to)))).join(',')})`;
    const still = isIdentity(by0.map((v, i) => (i > 11 && i < 15 ? 0 : v)));
    const made = new Map<ExpressId, Later>();
    return (rel) => {
      const hit = made.get(rel);
      if (hit) return hit;
      const M = mul(by0, rescaled(placementMatrix(store, rel), by));
      const point = make(() => `IFCCARTESIANPOINT(${list([M[12]!, M[13]!, M[14]!], digits)})`);
      let [z, x]: Later[] = [() => '$', () => '$'];
      if (still && store.typeName(rel) === 'IFCAXIS2PLACEMENT3D') {
        // 돌리지 않으면 적힌 방향을 그대로 쓴다
        const [a, b] = ['Axis', 'RefDirection'].map((n) => ref(attr(store, rel, n)));
        for (const d of [a!, b!]) if (store.has(d)) hold(d);
        if (store.has(a!)) z = raw(a!);
        if (store.has(b!)) x = raw(b!);
      } else if (!still || rel) {
        z = make(() => `IFCDIRECTION(${list([M[8]!, M[9]!, M[10]!], 15)})`);
        x = make(() => `IFCDIRECTION(${list([M[0]!, M[1]!, M[2]!], 15)})`);
      }
      const axis = make(() => `IFCAXIS2PLACEMENT3D(${point()},${z!()},${x!()})`);
      made.set(rel, axis);
      return axis;
    };
  }
  /** 배치의 RelativePlacement를 새 축으로 */
  function reseat(id: ExpressId, axisOf: (rel: ExpressId) => Later): void {
    const rel = ref(attr(store, id, 'RelativePlacement'));
    const kid = store.has(rel) ? rel : 0;
    edit(id, 1, axisOf(kid));
    if (kid) release(kid);
    else if (rel) missing--;
  }

  /** 묶은 층(건물·대지)의 배치에 놓인 배치들을 남는 층의 배치로 옮긴다. 자리를 다시 적은 수를 준다 */
  function rebase(): Record<'hall' | 'storey', number> {
    const kids = new Map<ExpressId, ExpressId[]>();
    const seats = new Map<ExpressId, [mine: M4, to: M4, seat: ExpressId, rank: MergeRank]>();
    // 배치 하나를 건물과 대지가 함께 쓰면 안쪽의 것으로 옮긴다
    const pairs = [...joined!.pairs.values()].sort(([a], [b]) => RANKS.indexOf(b.rank) - RANKS.indexOf(a.rank));
    for (const [mine, to] of pairs)
      if (mine.seat && !seats.has(mine.seat)) {
        seats.set(mine.seat, [Float64Array.from(mine.at), Float64Array.from(to.at), to.seat, mine.rank]);
        kids.set(mine.seat, []);
      }
    const parentOf = (id: ExpressId): ExpressId => ref(attr(store, id, 'PlacementRelTo'));
    if (seats.size) for (const id of store.idsOf('IFCLOCALPLACEMENT')) kids.get(parentOf(id))?.push(id);
    // 층의 배치가 다른 층의 배치에 놓였으면(2층을 1층 위에) 위의 것부터 비운다. 거꾸로 하면 곧 사라질 배치를 다시 적는다
    const depths = new Map<ExpressId, number>();
    for (const id of seats.keys()) {
      const way: ExpressId[] = [];
      for (let p = id; p && !depths.has(p) && way.length < 10_000; p = parentOf(p)) way.push(p);
      let depth = depths.get(parentOf(way.at(-1) ?? id)) ?? 0;
      for (const p of way.reverse()) depths.set(p, (depth += +seats.has(p)));
    }
    const n = { hall: 0, storey: 0 };
    for (const [id, [mine, to, seat, rank]] of [...seats].sort(([a], [b]) => depths.get(b)! - depths.get(a)!)) {
      const list = kids.get(id)!.filter((kid) => !gone[f.slot(kid)]);
      // 다른 제품이나 다른 종류의 배치도 쓰는 배치는 제자리에 남는다
      if (gone[f.slot(id)] || uses[f.slot(id)] !== list.length) continue;
      const D = mul(invert(to)!, mine);
      const axisOf = sameMatrix(D, identity(), slack, false) ? null : axes(D);
      for (const kid of list) {
        edit(kid, 0, () => (seat ? `#${seat}` : '$'));
        if (axisOf) {
          reseat(kid, axisOf);
          n[rank === 'storey' ? rank : 'hall']++;
        }
        release(id);
      }
    }
    return n;
  }

  /** 배치가 없는 건물과 건물 없는 층의 높이도 파일과 함께 옮긴다 */
  function lift(): void {
    const floors = mineHere.filter((s) => s.rank === 'storey' && live(s.id));
    const { halls, rises, notes: told } = liftPlaces(store, floors, new Map(rest.map((s) => [s.id, s])), seat.at[2], live, { k, symbol: wanted.symbol });
    notes.push(...told);
    for (const [id, rise] of rises) edit(id, store.schema.attrIndex(store.type(id), 'Elevation'), () => formatReal(Number((rise / k).toFixed(digits))));
    // 배치가 없는 건물의 0은 문맥의 좌표계를 뺀 모형의 0이다. 형상이 있으면 place()가 형상의 자리에 놓는다
    const B = mul(S, invert(W0)!);
    const axisOf = axes(B);
    const drawn = (id: ExpressId): boolean => !!ref(attr(store, id, 'Representation'));
    for (const id of halls) {
      if (drawn(id)) continue;
      const axis = axisOf(0);
      const at = make(() => `IFCLOCALPLACEMENT($,${axis()})`);
      settled.set(id, at);
      edit(id, store.schema.attrIndex(store.type(id), 'ObjectPlacement'), at);
    }
    const lifted = new Set(halls);
    rest = rest.map((s) => {
      const hall = s.hall.startsWith(`${file}#`) ? Number(s.hall.slice(file.length + 1)) : 0;
      if (rises.has(s.id)) return { ...s, rise: rises.get(s.id)! };
      if (s.rank === 'storey' && lifted.has(hall)) return { ...s, ground: transformPoint(drawn(hall) ? mul(T, W0) : T, [0, 0, 0])[2]! * k };
      return s.rank === 'building' && settled.has(s.id) ? { ...s, own: seat.at[2], z: seat.at[2], spot: [seat.at[0], seat.at[1]] as [number, number], at: Array.from(B) } : s;
    });
  }

  /** 부모가 없는 배치마다 S를 앞에 곱한다. 옮긴 수를 준다 */
  function place(): number {
    const axisOf = axes(S);
    let n = 0;
    for (const id of store.idsOf('IFCLOCALPLACEMENT')) {
      if (gone[f.slot(id)] || store.has(ref(attr(store, id, 'PlacementRelTo')))) continue;
      reseat(id, axisOf);
      n++;
    }
    // 배치가 없는 제품은 문맥의 원점에 놓인다
    for (const id of store.idsOf('IFCPRODUCT', true)) {
      if (store.has(ref(attr(store, id, 'ObjectPlacement'))) || !(ref(attr(store, id, 'Representation')) || store.isA(id, 'IFCGRID'))) continue;
      const axis = axisOf(0);
      edit(id, store.schema.attrIndex(store.type(id), 'ObjectPlacement'), make(() => `IFCLOCALPLACEMENT($,${axis()})`));
      n++;
    }
    return n;
  }

  // ── GlobalId ──
  const clash = new Set<ExpressId>();
  for (const list of base.guids)
    for (const g of list.split('\n')) {
      const id = g && store.byGuid(g);
      if (id) clash.add(id);
    }
  const guids: string[] = [];
  let [renamed, spatial, elements, twins] = [0, 0, 0, 0];
  for (const id of store.idsOf('IFCROOT', true)) {
    const g = store.guid(id);
    if (gone[f.slot(id)] || g === null) continue;
    const taken = clash.has(id) || store.byGuid(g) !== id;
    const now = taken ? newGuid() : g;
    guids.push(now);
    if (store.isA(id, 'IFCELEMENT')) {
      elements++;
      if (clash.has(id)) twins++;
    }
    if (!taken) continue;
    renamed++;
    edit(id, 0, () => strRaw(now));
    if (store.isA(id, 'IFCSPATIALSTRUCTUREELEMENT')) spatial++;
  }
  note('guid', renamed, spatial ? { of: spatial } : {});
  if (elements && twins === elements) note('same', elements);
  note('missing', missing);
  // 머리는 처음 연 파일의 것만 남는다
  const { author, organization, originatingSystem, authorization } = store.header;
  const head = [...new Set([...author, ...organization, originatingSystem, authorization].map((t) => t.trim()).filter(Boolean))];
  note('head', head.length, { detail: head.join(', ') });

  // ── 길이 ──
  const lengths = scale && new Lengths(store, scale, (id) => !gone[f.slot(id)], (id) => uses[f.slot(id)]!, priced);
  if (lengths) {
    let n = 0;
    for (let q = 0; q < ids.length; q++) if (!gone[q]) n += lengths.look(ids[q]!);
    for (const [id, arg, text] of lengths.edits) edit(id, arg, () => text);
    n += lengths.edited;
    const left = [...store.idsOf('IFCPROPERTY', true)].filter((id) => !gone[f.slot(id)] && untyped(store, id)).length;
    if (left) notes.unshift({ code: 'plain', n: left, detail: metre.symbol });
    if (n) notes.unshift({ code: 'length', n, detail: `${metre.symbol} → ${wanted.symbol}` });
    if (lengths.unclear.size) {
      stop('length', differ);
      stop('unclear', { n: lengths.unclear.size, detail: [...lengths.unclear].slice(0, 3).map(([name, id]) => `${name} #${id}`).join(', ') + (lengths.unclear.size > 3 ? ' …' : '') });
      return done();
    }
  }

  // ── 번호 ──
  for (let q = 0; q < ids.length; q++) if (!gone[q]) at[q] = base.next + kept++;
  let next = base.next + kept + extra.length;
  for (const r of lost.keys()) lost.set(r, next++);
  if (next - 1 > ID_LIMIT) {
    stop('ids');
    return done();
  }
  const now = (c: MergeContext): MergeContext => ({ ...c, id: moved(c.id), subs: c.subs.map(([key, id]) => [key, moved(id)]) });
  const renumbered = new Map(fresh.map((c) => [c.id, now(c)]));
  const newSubs = new Set(freshSubs);
  const grown: MergeBase = {
    ...base,
    next,
    guids: [...base.guids, guids.join('\n')],
    contexts: contexts.map((c, i) => (i < base.contexts.length ? { ...c, subs: c.subs.map((s) => (newSubs.has(s) ? [s[0], moved(s[1])] : s)) } : renumbered.get(c.id)!)),
    twins: [...base.twins, ...twinned.filter(([, id]) => !alias.has(id) && !gone[f.slot(id)]).map(([key, id]): [string, ExpressId] => [key, moved(id)])],
    entities: base.entities + kept + extra.length,
    missing: base.missing + missing,
    added: [...base.added, ...fresh.map((c) => moved(c.id))],
    ...(joined ? {} : { free: [...base.free!, ...rest.filter((s) => !s.hall).map((s) => ({ ...s, id: moved(s.id), seat: 0, inside: [] }))] }),
    ...(joined ? { places: [...joined.before, ...rest.map((s) => ({ ...s, id: moved(s.id), seat: settled.has(s.id) ? Number(settled.get(s.id)!().slice(1)) : s.seat && moved(s.seat), inside: [] }))] } : {}),
    ...(same ? { same: [...base.same!, ...same.fresh.map((s) => ({ ...s, id: moved(s.id) }))], sheets: same.sheets.map((s) => s()) } : {}),
  };
  const part: MergePart = { stops, notes, base: grown, ...(joined ? { loose: joined.loose } : {}) };
  if (write) part.blob = new Blob(statements() as BlobPart[], { type: 'application/x-step' });
  return part;

  /** 남긴 문장들을 파일 차례대로, 문장 사이의 주석과 함께 */
  function statements(): Uint8Array[] {
    const b = f.bytes;
    let out = new Sink();
    const decode = ifcRawDecoder(b);
    /** 이 문장에서 바꿔 적을 길이 수들 가운데 다음 것 */
    let [hit, hits] = [0, 0];
    /** [s, e)를 옮기며 번호와 길이만 바꾼다 */
    const copy = (s: number, e: number): void => {
      let [from, i] = [s, s];
      const numbers = lengths?.spans;
      while (hit < hits && numbers![2 * hit]! < s) hit++;
      const swap = (end: number, text: string): void => {
        out.bytes(b, from, i);
        out.text(text);
        from = i = end;
      };
      while (i < e) {
        if (hit < hits && numbers![2 * hit] === i) {
          const end = numbers![2 * hit++ + 1]!;
          swap(end, scale!.text(bytesToRaw(b, i, end)));
          continue;
        }
        const c = b[i]!;
        const comment = c === 0x2f && b[i + 1] === 0x2a;
        if (c === 0x27 || comment) {
          const end = comment ? skipComment(b, i, e) : skipString(b, i, e);
          let wide = false;
          for (let j = i; j < end && !wide; j++) wide = b[j]! >= 0x80;
          if (!wide) i = end;
          else if (comment) swap(end, `/*${encodeStepString(decodeStepString(b, i + 2, end - 2, undefined, decode))}*/`);
          else swap(end, strRaw(decodeStepString(b, i + 1, end - 1, undefined, decode)));
        } else if (c === 0x22) {
          for (i++; i < e && b[i] !== 0x22; ) i++;
          i++;
        } else if (c === 0x23 || c === 0x40) {
          let [j, r] = [i + 1, 0];
          for (; j < e && b[j]! >= 0x30 && b[j]! <= 0x39; j++) r = r * 10 + b[j]! - 0x30;
          if (j > i + 1) swap(j, `#${moved(r)}`);
          else i = j;
        } else i++;
      }
      out.bytes(b, from, e);
    };
    /** 문장이 아닌 자리의 주석만 */
    const comments = (s: number, e: number): void => {
      for (let i = s; i < e; )
        if (b[i] === 0x2f && b[i + 1] === 0x2a) {
          const end = skipComment(b, i, e);
          copy(i, end);
          out.text(base.newline);
          i = end;
        } else i = b[i] === 0x27 ? skipString(b, i, e) : i + 1;
    };
    let pos = f.dataRange[0];
    for (let q = 0; q < ids.length; q++) {
      const id = ids[q]!;
      const [s, e] = f.span(id)!;
      comments(pos, s);
      pos = e;
      if (gone[q]) continue;
      const sheet = same?.late.get(id);
      if (sheet) {
        // 뒤에 오는 파일의 항목을 더 적을 수 있게, 도면층은 다 합친 뒤에 적는다
        const [spans, main] = [f.argSpans(id)!, out];
        [sheet.head, sheet.tail] = [[s, spans[4]!], [spans[5]!, e]].map(([a, b]) => {
          out = new Sink();
          copy(a!, b!);
          return out.all();
        });
        out = main;
        continue;
      }
      [hit, hits] = [0, lengths?.look(id) ?? 0];
      let from = s;
      const spans = edits.has(id) ? f.argSpans(id)! : null;
      for (const [arg, text] of [...(edits.get(id) ?? [])].sort((x, y) => x[0] - y[0])) {
        copy(from, spans![2 * arg]!);
        out.text(text());
        from = spans![2 * arg + 1]!;
      }
      copy(from, e);
      hits = 0;
      out.text(base.newline);
    }
    comments(pos, f.dataRange[1]);
    extra.forEach((text, i) => out.text(`#${base.next + kept + i}=${text()};${base.newline}`));
    out.flush();
    return out.chunks;
  }
}

/** 글 속의 치수: 300x600, 12 mm, 5' */
const SIZED = /\d\.?\s*(?:[x×]\s*\d|(?:mm|cm|m|in|ft|inch|feet|["'″′])(?![\p{L}\d²³]))/iu;
/** 길이 형이 아니라 단위를 바꾸지 않는, 치수일 수 있는 값이 든 속성인지. 단위를 따로 적은 것은 그 단위대로 읽힌다 */
function untyped(store: IfcStore, id: ExpressId): boolean {
  if (ref(attr(store, id, 'Unit'))) return false;
  const sized = (v: StepValue): boolean => {
    if (Array.isArray(v)) return v.some(sized);
    if (!(v instanceof StepTyped)) return false;
    return /^IFC(REAL|INTEGER|NUMERICMEASURE)$/.test(v.type) ? Number(v.value) !== 0 : /^IFC(LABEL|TEXT|IDENTIFIER)$/.test(v.type) && SIZED.test(str(v.value));
  };
  return store.get(id)!.args.some(sized);
}

/** 옮긴 자리를 배치에 넣을 수 없는 까닭 */
function seatIn(store: IfcStore, S: M4): 'placement' | 'load' | null {
  const top = (id: ExpressId): boolean => !store.has(ref(attr(store, id, 'PlacementRelTo')));
  // 앱은 격자를 찾지 못한 격자 배치를 문맥의 원점에 놓는다
  if (store.idsOf('IFCGRIDPLACEMENT').length && !store.idsOf('IFCGRID').length) return 'placement';
  if (store.idsOf('IFCLINEARPLACEMENT').some(top)) return 'placement';
  // 서로를 부모로 삼은 배치에는 맨 위가 없다
  const known = new Set<ExpressId>();
  for (const id of store.idsOf('IFCOBJECTPLACEMENT', true)) {
    const path = new Set<ExpressId>();
    for (let p = id; store.has(p) && !known.has(p); p = ref(attr(store, p, 'PlacementRelTo'))) {
      if (path.has(p)) return 'placement';
      path.add(p);
    }
    for (const p of path) known.add(p);
  }
  // 하중과 구속은 전역 축으로 적을 수 있다
  if (!isIdentity(S.map((v, i) => (i > 11 && i < 15 ? 0 : v))) && (store.idsOf('IFCSTRUCTURALACTIVITY', true).length || store.idsOf('IFCSTRUCTURALITEM', true).length)) return 'load';
  return null;
}

/** 곡선의 매개변수(원·타원)는 평면각으로 적는다 */
const kindOf = (measure: string): string | undefined => (measure.toUpperCase() === 'IFCPARAMETERVALUE' ? ANGLE : measureUnitType(measure));

/**
 * 전역 단위로 읽는 값 가운데 종류가 odd인 것: [개체, Unit 칸 자리(없으면 -1), 종류들]. Unit을 적은 속성과 단위가 함께 있는 IfcMeasureWithUnit은 전역 단위를 쓰지 않고,
 * B-스플라인의 매듭과 무늬 좌표는 각이 아니다
 */
function* unitUses(store: IfcStore, odd: ReadonlySet<string>): Generator<[ExpressId, number, Set<string>]> {
  const { table } = store.schema;
  const reach = new Map<AttrType, boolean>();
  const named = (name: string): boolean => {
    const list = table.selects.get(name);
    return list ? list.some((n) => named(n.toUpperCase())) : odd.has(kindOf(name) ?? '');
  };
  const reaches = (t: AttrType): boolean => {
    let hit = reach.get(t);
    if (hit === undefined) reach.set(t, (hit = 'of' in t ? reaches(t.of) : t.k === 'defined' || t.k === 'select' ? named(t.name) : false));
    return hit;
  };
  const gather = (v: StepValue | undefined, t: AttrType, into: Set<string>): void => {
    let kind: string | undefined;
    if (Array.isArray(v)) for (const x of v) gather(x, 'of' in t ? t.of : t, into);
    else if (v instanceof StepTyped) kind = kindOf(v.type);
    else if (typeof v === 'number' && t.k === 'defined') kind = kindOf(t.name);
    if (kind && odd.has(kind)) into.add(kind);
  };
  for (let code = 0; code < table.names.length; code++) {
    const name = table.names[code]!;
    if (name === 'IFCMEASUREWITHUNIT' || /BSPLINE|TEXTURE/.test(name)) continue;
    const defs = table.attrs[code]!;
    const at = defs.flatMap((d, i) => (reaches(d.type) ? [i] : []));
    if (!at.length) continue;
    const unit = defs.findIndex((d) => d.name === 'Unit');
    for (const id of store.idsOf(code)) {
      const { args } = store.get(id)!;
      if (unit >= 0 && ref(args[unit])) continue;
      const kinds = new Set<string>();
      for (const i of at) gather(args[i], defs[i]!.type, kinds);
      if (kinds.size) yield [id, unit, kinds];
    }
  }
}

// ───────────────────────── 합친 파일 ─────────────────────────

/** 처음 연 파일(고친 것까지)의 마지막 DATA 구역 끝에 조각들을 끼우고, 다시 읽어 개체와 참조의 수를 맞춰 본다 */
async function mergeFile(store: IfcStore, w: Writer, base: MergeBase, blobs: readonly Blob[], zip: boolean): Promise<MergedFile> {
  let ov = w.overlay;
  /** 처음 연 파일의 개체 하나의 목록에 더 적는다 */
  const grow = (id: ExpressId, name: string, more: readonly ExpressId[]): void => {
    if (ov === w.overlay) ov = ov.fork();
    const arg = store.schema.attrIndex(store.type(id), name);
    ov.apply({ k: 'arg', id, arg, before: ov.current(id)!.args[arg]!, after: refListRaw([...refs(attr(store, id, name)), ...more]) });
  };
  if (base.added.length) grow(base.project, 'RepresentationContexts', base.added);
  const late: (Uint8Array | string)[] = [];
  for (const { id, lots, head, tail } of base.sheets ?? []) {
    if (head) late.push(head, refListRaw(lots.flat()), tail!, base.newline);
    else if (lots.some((l) => l.length)) grow(id, 'AssignedItems', lots.flat());
  }
  const sp = splice(w.base, ov, w.headerArgs(true), base.newline, true);
  const all: (Uint8Array | Blob)[] = [...sp.parts.slice(0, sp.room), ...blobs, ...(late.length ? [new Blob(late as BlobPart[])] : []), ...sp.parts.slice(sp.room)];
  let blob = new Blob(all as BlobPart[], { type: 'application/x-step' });
  const problems = sp.problems.slice();
  let bytes: Uint8Array | undefined;
  try {
    bytes = new Uint8Array(await blob.arrayBuffer());
    const g = new StepFile(bytes);
    let missing = 0;
    danglingRefs(bytes, (id) => g.has(id), () => missing++);
    const projects = g.typeNames.indexOf('IFCPROJECT');
    if (g.skipped || g.truncated || g.count !== base.entities || missing !== base.missing || g.typeIndices().filter((t) => t === projects).length !== 1) problems.push({ code: 'merge.check', message: '합친 파일을 다시 읽어 보니 엔터티나 참조의 수가 맞지 않습니다. 이 파일은 쓰지 마세요.' });
  } catch {
    // .ifc는 조각만으로 이미 다 만들었고, .ifczip은 CRC를 셈하려면 다 읽어야 한다
    if (zip && !bytes) throw new RangeError('Array buffer allocation failed');
    problems.push({ code: 'merge.memory', message: '메모리가 모자라 합친 파일을 다시 읽어 확인하지 못했습니다.' });
  }
  if (zip) blob = new Blob(zipStored(zipEntryName(w.opts.fileName), [bytes!], new Date()) as BlobPart[], { type: 'application/zip' });
  return { blob, added: base.entities - store.count, problems };
}
