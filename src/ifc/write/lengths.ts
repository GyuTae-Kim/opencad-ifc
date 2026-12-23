/**
 * 길이의 단위가 다른 파일을 합칠 때(59차 — merge.ts) 더하는 파일의 길이를 처음 연 파일의 단위로 다시 적기.
 *
 * 어느 수가 길이인지는 스키마 표에서 정한다(buildingSMART가 공개한 EXPRESS 세 판에서 만든 표): IfcLengthMeasure와 그 아래 형으로 선언한 인자는 모두 길이이고,
 * 길이가 들 수 있는 SELECT(IfcValue·IfcSizeSelect·IfcCurveMeasureSelect …)는 IFCLENGTHMEASURE(…)처럼 감싼 것만 길이다. 거기에 더하는 것과 그 근거
 * (IFC4.3 문서의 그 개체 쪽을 웹 도구가 옮긴 요지로 보았다. 「정함」은 스스로 정한 것):
 * - IfcGeometricRepresentationContext.Precision은 REAL이지만 두 점을 같다고 볼 거리다(단위는 적혀 있지 않아 길이로 정함)
 * - 매개변수(IfcParameterValue)는 그대로 둔다. IfcVector.Magnitude·반지름·조절점·Depth를 F배 하면 같은 매개변수가 F배 한 점을 가리킨다: λ'(u) = F·λ(u).
 *   그렇지 않은 것이 셋이다. ① IfcPlane의 u·v와 원통의 v는 길이다 — IfcRectangularTrimmedSurface·IfcPointOnSurface의 그 값은 F배 하고, IfcPcurve의 평면 곡선은
 *   바탕 곡면의 u·v가 모두 길이면 F배, 모두 아니면 그대로, 섞였으면 가릴 수 없다. ② IfcPolynomialCurve의 계수는 F^(1-i)배 한다(u를 길이로 보든 호 길이로 재든 같은 곡선 — 정함).
 *   ③ 매개변수의 뜻이 문서에 없는 곡선(나선·IfcIndexedPolyCurve·IfcCurveSegment를 이은 것)을 매개변수로 자르면 가릴 수 없다
 * - 무늬 좌표는 길이가 아니므로 IfcSurfaceTexture.TextureTransform 아래의 점은 그대로 둔다
 * - 제 단위가 따로 적힌 값(Unit·DefiningUnit·표의 열·시계열·IfcMeasureWithUnit)은 전역 단위를 쓰지 않으므로 그대로 둔다
 * 하나라도 가릴 수 없으면 그 자리의 이름을 모아 두고, 부르는 쪽이 그 파일을 더하지 않는다
 */
import type { AttrType, ExpressId } from '../../contracts';
import { StepEnum, StepTyped, type StepValue } from '../../kernel/part21';
import { measureUnitType, modelUnits } from '../model/units';
import { attr, numOf, ref, refs } from '../model/util';
import type { IfcStore } from '../parse/store';
import { formatReal } from './encode';
import { bytesToRaw } from './raw';
import { isKeyChar, skipComment, skipSpace, skipString } from './scan';

// ───────────────────────── 배율 ─────────────────────────

/** 수의 글에서 소수점만 n자리 옮긴다. 적힌 숫자는 하나도 잃지 않는다. 0은 그대로 */
export function shift(text: string, n: number): string {
  const [, sign, whole, part, exp] = /^([+-]?)(\d*)\.?(\d*)(?:[Ee]([+-]?\d+))?$/.exec(text)!;
  const digits = whole! + part!;
  if (!/[1-9]/.test(digits)) return text;
  if (exp !== undefined) {
    const e = Number(exp) + n;
    return `${sign}${whole || '0'}.${part}${e ? `E${e}` : ''}`;
  }
  const at = whole!.length + n;
  const all = at < 0 ? '0'.repeat(-at) + digits : digits.padEnd(at, '0');
  const cut = Math.max(at, 0);
  return `${sign}${all.slice(0, cut).replace(/^0+(?=\d)/, '') || '0'}.${all.slice(cut).replace(/0+$/, '')}`;
}

/** 길이 단위 하나를 다른 것으로 */
export interface Scale {
  /** 곱할 수 */
  by: number;
  /** 수의 글을 by^power배 한 글 */
  text(t: string, power?: number): string;
  value(v: number): number;
}
export function scaleOf(from: number, to: number): Scale {
  // 304.8·0.001의 끝자리에 붙은 셈의 찌꺼기를 턴다
  const tidy = (v: number): number => (Math.abs(Number(v.toPrecision(12)) / v - 1) < 1e-14 ? Number(v.toPrecision(12)) : v);
  const [by, over] = [tidy(from / to), tidy(to / from)];
  const tens = Math.round(Math.log10(by));
  // 1/304.8처럼 끝없는 수를 곱하지 않고 304.8로 나눈다: 어느 쪽이든 셈은 한 번이다
  const value = (v: number): number => (String(over).length < String(by).length ? v / over : v * by);
  if (Math.abs(by / 10 ** tens - 1) < 1e-12) return { by, value, text: (t, power = 1) => shift(t, tens * power) };
  return { by, value, text: (t, power = 1) => (Number(t) ? formatReal(power === 1 ? value(Number(t)) : Number(t) * by ** power) : t) };
}

/** 길이의 단위가 미터로 어떻게 바뀌는지 파일에 다 적혀 있는지(하나만 배정되고, IfcSIUnit METRE이거나 거기에 닿는 환산) */
export function statesLength(store: IfcStore): boolean {
  const sure = (id: ExpressId, depth: number): boolean => {
    const name = attr(store, id, 'Name');
    if (store.typeName(id) === 'IFCSIUNIT') return name instanceof StepEnum && name.value === 'METRE';
    const by = ref(attr(store, id, 'ConversionFactor'));
    return depth < 4 && numOf(attr(store, by, 'ValueComponent')) > 0 && sure(ref(attr(store, by, 'UnitComponent')), depth + 1);
  };
  const { id } = modelUnits(store).length;
  const twice = [...store.idsOf('IFCUNITASSIGNMENT')].some((a) => refs(attr(store, a, 'Units')).some((u) => u !== id && (attr(store, u, 'UnitType') as StepEnum | null)?.value === 'LENGTHUNIT') && refs(attr(store, a, 'Units')).includes(id));
  return id > 0 && !twice && sure(id, 0);
}

// ───────────────────────── 어느 수가 길이인지 ─────────────────────────

/** 세 스키마에서 길이인 정의형은 IfcLengthMeasure·IfcPositiveLengthMeasure·IfcNonNegativeLengthMeasure뿐이다 */
const isLength = (name: string): boolean => measureUnitType(name) === 'LENGTHUNIT';
/** 인자의 수: 없음 / 모두 길이 / 길이라고 감싼 것만 / 길이가 들 수 없는 SELECT */
const [NONE, ALL, WRAPPED, OTHER] = [0, 1, 2, 3] as const;
interface Modes {
  /** 인자마다 */
  of: Uint8Array;
  /** Unit 칸의 자리(-1 없음) */
  unit: number;
}
type Kept = (arg: number, item: number) => boolean;
const always: Kept = () => true;

/** 곡선을 매개변수로 자르는 것: [클래스, 곡선, 매개변수들] */
const CUTS: readonly (readonly [string, string, ...string[]])[] = [
  ['IFCTRIMMEDCURVE', 'BasisCurve', 'Trim1', 'Trim2'],
  ['IFCSWEPTDISKSOLID', 'Directrix', 'StartParam', 'EndParam'],
  ['IFCSURFACECURVESWEPTAREASOLID', 'Directrix', 'StartParam', 'EndParam'],
  ['IFCFIXEDREFERENCESWEPTAREASOLID', 'Directrix', 'StartParam', 'EndParam'],
  ['IFCPOINTONCURVE', 'BasisCurve', 'PointParameter'],
  ['IFCPOINTBYDISTANCEEXPRESSION', 'BasisCurve', 'DistanceAlong'],
];
/** 매개변수의 뜻이 문서에 있고, 조절점과 길이를 F배 하면 같은 매개변수가 F배 한 점을 가리키는 곡선 */
const PACED = /^IFC(LINE|CIRCLE|ELLIPSE|POLYLINE|(RATIONAL)?(BSPLINECURVE(WITHKNOTS)?|BEZIERCURVE))$/;
const isParam = (v: StepValue | undefined): boolean => (Array.isArray(v) ? v.some(isParam) : typeof v === 'number' || (v instanceof StepTyped && v.type === 'IFCPARAMETERVALUE'));
const REAL = /[+-]?(\d+\.?\d*|\.\d+)([Ee][+-]?\d+)?/g;

export class Lengths {
  /** 방금 살핀 문장에서 바꿔 적을 수들의 [시작, 끝) */
  spans = new Uint32Array(64);
  /** 통째로 다시 적을 인자(번호, 자리, 새 글)와 거기서 바뀐 수 */
  readonly edits: [ExpressId, number, string][] = [];
  edited = 0;
  /** 가릴 수 없는 자리의 이름 → 처음 나온 번호 */
  readonly unclear = new Map<string, ExpressId>();
  private readonly modes: (Modes | null | undefined)[] = [];
  /** 전역 단위를 쓰지 않는 값 */
  private readonly kept = new Map<ExpressId, Kept>();

  /** live: 합친 파일에 남는지, used: 그 개체를 가리키는 수, own: 제 단위를 따로 적어 값을 그대로 둘 수량들 */
  constructor(
    private readonly store: IfcStore,
    private readonly scale: Scale,
    private readonly live: (id: ExpressId) => boolean,
    private readonly used: (id: ExpressId) => number,
    own: Iterable<ExpressId>,
  ) {
    for (const id of own) this.kept.set(id, always);
    this.values();
    this.curves();
    this.surfaces();
  }

  private blame(id: ExpressId, name = ''): void {
    const { store } = this;
    const code = store.type(id);
    const key = (code < 0 ? store.typeName(id) : store.schema.table.display[code]!) + (name && `.${name}`);
    if (!this.unclear.has(key)) this.unclear.set(key, id);
  }
  private *all(name: string): Generator<ExpressId> {
    for (const id of this.store.idsOf(name, true)) if (this.live(id)) yield id;
  }

  /** 그 문장에서 바꿔 적을 수를 찾아 spans에 두고 몇 개인지 준다 */
  look(id: ExpressId): number {
    const { store } = this;
    const code = store.type(id);
    let m: Modes | null | undefined = null;
    if (code >= 0) {
      m = this.modes[code];
      if (m === undefined) this.modes[code] = m = this.modesOf(code);
      if (!m) return 0;
    }
    const n = this.scan(id, m, this.kept.get(id));
    if (!n || !m || m.unit < 0) return n;
    const unit = ref(store.attr(id, m.unit));
    if (unit && !store.has(unit)) this.blame(id, 'Unit');
    return unit ? 0 : n;
  }

  private modesOf(code: number): Modes | null {
    const { table } = this.store.schema;
    const name = table.names[code]!;
    // 값과 단위가 함께 있다
    if (name === 'IFCMEASUREWITHUNIT') return null;
    const inside = (select: string, hit: (n: string) => boolean): boolean => table.selects.get(select)!.some((n) => (table.selects.has(n) ? inside(n, hit) : hit(n)));
    const numeric = (n: string): boolean => /REAL|NUMBER|INTEGER/.test(table.defined.get(n) ?? '');
    const mode = (t: AttrType): number => {
      if ('of' in t) return mode(t.of);
      if (t.k === 'defined') return isLength(t.name) ? ALL : NONE;
      if (t.k !== 'select') return NONE;
      return inside(t.name, (n) => isLength(n)) ? WRAPPED : inside(t.name, numeric) ? OTHER : NONE;
    };
    const defs = table.attrs[code]!;
    const of = Uint8Array.from(defs, (d) => (name === 'IFCGEOMETRICREPRESENTATIONCONTEXT' && d.name === 'Precision' ? ALL : mode(d.type)));
    return of.some((v) => v > 0) ? { of, unit: defs.findIndex((d) => d.name === 'Unit') } : null;
  }

  /** 문장의 수를 하나씩. m이 없으면(스키마에 없는 클래스) 수가 하나라도 있으면 가릴 수 없다 */
  private scan(id: ExpressId, m: Modes | null, kept: Kept | undefined): number {
    const { store } = this;
    const b = store.file.bytes;
    const [s, end] = store.file.span(id)!;
    const digit = (k: number): boolean => b[k]! >= 0x30 && b[k]! <= 0x39;
    const name = (arg: number): string => (m ? (store.schema.table.attrs[store.type(id)]![arg]?.name ?? '') : '');
    let [i, n, depth, arg, item, wrap, inside] = [s, 0, 0, 0, 0, '', 0];
    let any = false;
    while (i < end) {
      const c = b[i]!;
      if (c <= 0x20) {
        i++;
        continue;
      }
      if (c === 0x2f && b[i + 1] === 0x2a) {
        i = skipComment(b, i, end);
        continue;
      }
      any ||= depth > 0 && (depth > 1 || c !== 0x29);
      if (c === 0x27) i = skipString(b, i, end);
      else if (c === 0x22) {
        for (i++; i < end && b[i] !== 0x22; ) i++;
        i++;
      } else if (c === 0x23 || c === 0x40) for (i++; i < end && digit(i); ) i++;
      else if (c === 0x28) {
        depth++;
        i++;
      } else if (c === 0x29) {
        if (--depth < inside) [wrap, inside] = ['', 0];
        i++;
        if (!depth) break;
      } else if (c === 0x2c) {
        if (depth === 1) [arg, item] = [arg + 1, 0];
        else if (depth === 2 && !wrap) item++;
        i++;
      } else if (digit(i) || ((c === 0x2e || c === 0x2b || c === 0x2d) && (digit(i + 1) || (c !== 0x2e && b[i + 1] === 0x2e)))) {
        const from = i;
        // 0이 아닌 숫자가 있는지, 점과 지수의 수, 수의 꼴이 맞는지
        let [zero, dots, exps, odd] = [true, 0, 0, false];
        for (; i < end; i++) {
          const d = b[i]!;
          if (digit(i)) zero &&= exps > 0 || d === 0x30;
          else if (d === 0x2e) odd ||= ++dots > 1 || exps > 0;
          else if ((d | 0x20) === 0x65) odd ||= ++exps > 1 || !(digit(i + 1) || digit(i + 2));
          else if (d === 0x2b || d === 0x2d) odd ||= i > from && (b[i - 1]! | 0x20) !== 0x65;
          else break;
        }
        const mode = m ? m.of[arg] : ALL;
        const length = !!wrap && isLength(wrap);
        if (!m) this.blame(id);
        else if (!mode || kept?.(arg, item)) continue;
        else if (mode === ALL ? !wrap || length : length && mode === WRAPPED) {
          if (odd) this.blame(id, name(arg));
          if (zero) continue;
          if (2 * n === this.spans.length) {
            const wide = new Uint32Array(4 * n);
            wide.set(this.spans);
            this.spans = wide;
          }
          this.spans[2 * n] = from;
          this.spans[2 * n++ + 1] = i;
        } else if (mode === ALL || (mode === WRAPPED ? !store.schema.table.defined.has(wrap) : length)) this.blame(id, name(arg));
      } else if (c === 0x2e) {
        for (i++; i < end && b[i] !== 0x2e; ) i++;
        i++;
      } else if ((c | 0x20) >= 0x61 && (c | 0x20) <= 0x7a) {
        const from = i;
        while (i < end && isKeyChar(b[i])) i++;
        // 맨 앞의 클래스 이름은 감싼 것이 아니다
        if (depth && b[skipSpace(b, i, end)] === 0x28) [wrap, inside] = [bytesToRaw(b, from, i).toUpperCase(), depth + 1];
      } else i++;
    }
    // 끝의 선택 인자를 빠뜨린 것 말고는, 인자 수가 스키마와 다르면 자리로 무엇인지 알 수 없다
    const defs = m && store.schema.table.attrs[store.type(id)]!;
    const args = any ? arg + 1 : 0;
    if (defs && (args > defs.length || defs.slice(args).some((d) => !d.optional))) this.blame(id);
    return n;
  }

  // ── 제 단위가 있는 값 ──
  private values(): void {
    const { store } = this;
    const has = (id: ExpressId, name: string): boolean => {
      const u = ref(attr(store, id, name));
      if (u && !store.has(u)) this.blame(id, name);
      return u > 0;
    };
    for (const id of this.all('IFCPROPERTYENUMERATEDVALUE')) {
      const list = ref(attr(store, id, 'EnumerationReference'));
      if (store.has(list) && has(list, 'Unit')) this.kept.set(id, always);
    }
    for (const id of this.all('IFCPROPERTYTABLEVALUE')) {
      const units = ['DefiningUnit', 'DefinedUnit'].map((n) => has(id, n));
      if (units.some(Boolean)) this.kept.set(id, (arg) => !!units[arg - 2]);
    }
    /** 여럿이 함께 쓰는 값. 쓰는 곳마다 단위가 다르면 가릴 수 없다 */
    const said = new Map<ExpressId, string>();
    const share = (id: ExpressId, units: readonly boolean[]): void => {
      const text = units.map(Number).join('');
      if ((said.get(id) ?? text) !== text) this.blame(id);
      said.set(id, text);
      if (units.includes(true)) this.kept.set(id, (_, item) => units[units.length > 1 ? item : 0]!);
    };
    for (const id of this.all('IFCTABLE')) {
      const units = refs(attr(store, id, 'Columns')).map((c) => store.has(c) && has(c, 'Unit'));
      for (const row of refs(attr(store, id, 'Rows'))) share(row, [...units, false]);
    }
    for (const id of this.all('IFCTIMESERIES')) {
      const unit = has(id, 'Unit');
      for (const v of refs(attr(store, id, 'Values'))) share(v, [unit]);
    }
  }

  // ── 매개변수 ──
  private readonly pace = new Map<ExpressId, boolean>();
  private paced(id: ExpressId): boolean {
    const { store } = this;
    let ok = this.pace.get(id);
    if (ok !== undefined) return ok;
    // 저를 다시 가리키는 곡선에서 그친다
    this.pace.set(id, false);
    const type = store.typeName(id);
    const via = /^IFC(TRIMMEDCURVE|OFFSETCURVE[23]D)$/.test(type) ? 'BasisCurve' : /^IFC(SURFACE|SEAM|INTERSECTION)CURVE$/.test(type) ? 'Curve3D' : '';
    if (via) ok = this.paced(ref(attr(store, id, via)));
    else if (/^IFC((2D)?COMPOSITECURVE|COMPOSITECURVEONSURFACE|(OUTER)?BOUNDARYCURVE)$/.test(type)) ok = refs(attr(store, id, 'Segments')).every((s) => store.isA(s, 'IFCCOMPOSITECURVESEGMENT') && this.paced(ref(attr(store, s, 'ParentCurve'))));
    else ok = PACED.test(type);
    this.pace.set(id, ok);
    return ok;
  }
  private rewrite(id: ExpressId, arg: number, power: (item: number) => number): void {
    const { bytes } = this.store.file;
    const at = this.store.file.argSpans(id)!;
    let item = 0;
    const text = bytesToRaw(bytes, at[2 * arg]!, at[2 * arg + 1]!).replace(/\/\*[^]*?\*\//g, '').replace(REAL, (t) => {
      const now = this.scale.text(t, power(item++));
      if (now !== t) this.edited++;
      return now;
    });
    this.edits.push([id, arg, text]);
  }
  private curves(): void {
    const { store } = this;
    for (const [cls, curve, ...at] of CUTS) for (const id of this.all(cls)) if (at.some((a) => isParam(attr(store, id, a))) && !this.paced(ref(attr(store, id, curve)))) this.blame(id, curve);
    for (const id of this.all('IFCCURVESEGMENT')) for (const a of ['SegmentStart', 'SegmentLength']) if (isParam(attr(store, id, a))) this.blame(id, a);
    for (const id of this.all('IFCPOLYNOMIALCURVE')) for (const arg of [1, 2, 3]) if (Array.isArray(store.attr(id, arg))) this.rewrite(id, arg, (i) => 1 - i);
  }

  // ── 곡면의 u·v와 무늬 ──
  /** 곡면의 u와 v가 길이인지. 뜻을 모르면 null */
  private uv(id: ExpressId, depth = 0): readonly [boolean, boolean] | null {
    const { store } = this;
    const type = store.typeName(id);
    if (type === 'IFCPLANE') return [true, true];
    if (type === 'IFCCYLINDRICALSURFACE') return [false, true];
    if (/^IFC(SPHERICAL|TOROIDAL|(RATIONAL)?(BSPLINE|BEZIER))SURFACE(WITHKNOTS)?$/.test(type)) return [false, false];
    if (/^IFC(CURVEBOUNDEDPLANE|CURVEBOUNDEDSURFACE|RECTANGULARTRIMMEDSURFACE)$/.test(type)) return depth < 8 ? this.uv(ref(attr(store, id, 'BasisSurface')), depth + 1) : null;
    if (!/^IFCSURFACEOF(LINEAREXTRUSION|REVOLUTION)$/.test(type)) return null;
    const profile = ref(attr(store, id, 'SweptCurve'));
    return this.paced(ref(attr(store, profile, 'Curve') ?? attr(store, profile, 'OuterCurve'))) ? [false, false] : null;
  }
  private surfaces(): void {
    const { store } = this;
    for (const [cls, ...at] of [['IFCRECTANGULARTRIMMEDSURFACE', 'U1', 'V1', 'U2', 'V2'], ['IFCPOINTONSURFACE', 'PointParameterU', 'PointParameterV']] as const)
      for (const id of this.all(cls)) {
        const uv = this.uv(ref(attr(store, id, 'BasisSurface')));
        if (!uv) this.blame(id, 'BasisSurface');
        else at.forEach((_, i) => uv[i % 2] && this.rewrite(id, i + 1, () => 1));
      }
    const roots: ExpressId[] = [];
    for (const id of this.all('IFCPCURVE')) {
      const uv = this.uv(ref(attr(store, id, 'BasisSurface')));
      if (!uv || uv[0] !== uv[1]) this.blame(id, 'BasisSurface');
      else if (!uv[0]) roots.push(ref(attr(store, id, 'ReferenceCurve')));
    }
    for (const id of this.all('IFCSURFACETEXTURE')) roots.push(ref(attr(store, id, 'TextureTransform')));
    this.freeze(roots);
    // 좌표에서 무늬 좌표를 셈하는 식과 거리에 따라 어두워지는 식은 문서에 단위가 없다
    for (const id of this.all('IFCTEXTURECOORDINATEGENERATOR')) this.blame(id);
    for (const id of this.all('IFCLIGHTSOURCEPOSITIONAL')) for (const a of ['DistanceAttenuation', 'QuadricAttenuation']) if (numOf(attr(store, id, a)) !== 0) this.blame(id, a);
  }
  /** 그 아래 모두를 그대로 둔다. 바깥에서도 쓰는 것은 가릴 수 없다 */
  private freeze(roots: readonly ExpressId[]): void {
    const { store } = this;
    const met = new Map<ExpressId, number>();
    const stack: ExpressId[] = [];
    const meet = (id: ExpressId): void => {
      if (!store.has(id) || store.isA(id, 'IFCDIRECTION')) return;
      const n = met.get(id) ?? 0;
      met.set(id, n + 1);
      if (!n) stack.push(id);
    };
    roots.forEach(meet);
    for (let id = stack.pop(); id !== undefined; id = stack.pop()) store.file.forEachRef(id, meet);
    for (const [id, n] of met) {
      this.kept.set(id, always);
      if (n !== this.used(id)) this.blame(id);
    }
  }
}
