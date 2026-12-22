/**
 * IDS 파일(.ids — buildingSMART Information Delivery Specification 1.0의 XML) 읽기(40차). 근거: buildingSMART의 ids.xsd(version 1.0.0)와 Documentation의 specifications·restrictions·갈래별 글.
 * XML을 평범한 자료(contracts IdsFile)로만 바꾸고 셈은 하지 않는다. XSD에 맞지 않아 뜻을 정할 수 없는 조건은 버리지 않고 「셈하지 못함」(broken·troubles)으로 넘긴다.
 */
import type { IdsEntity, IdsFacet, IdsFile, IdsMust, IdsNeed, IdsSpec, IdsTrouble, IdsTroubleKind, IdsValue } from '../contracts';
import { kid, kids, parse, textOf } from './xml';

const IDS = 'http://standards.buildingsmart.org/IDS';

/** 열 수 없는 파일(message는 화면 글) */
export class IdsFileError extends Error {}

class Broken {
  constructor(
    readonly why: IdsTroubleKind,
    readonly detail: string,
  ) {}
}

const attrOf = (e: Element | undefined, name: string): string | undefined => e?.getAttribute(name)?.trim() || undefined;

const COUNTS = { length: 'length', minLength: 'minLength', maxLength: 'maxLength' } as const;

/** simpleValue 또는 xs:restriction. 글은 앞뒤 빈칸까지 그대로 둔다 */
function valueOf(e: Element, name: string): IdsValue {
  const one = kid(e, 'simpleValue');
  if (one) return { one: one.textContent ?? '' };
  const r = kid(e, 'restriction');
  if (!r) throw new Broken('missing', name);
  const v: IdsValue = { base: attrOf(r, 'base')?.replace(/^.*:/, '') ?? '' };
  for (const c of r.children) {
    const text = c.getAttribute('value') ?? '';
    const kind = c.localName;
    if (kind === 'annotation') continue;
    if (kind === 'enumeration') (v.enums ??= []).push(text);
    else if (kind === 'pattern') (v.patterns ??= []).push(text);
    else if (kind === 'minInclusive' || kind === 'minExclusive') v.min = [text, kind === 'minInclusive'];
    else if (kind === 'maxInclusive' || kind === 'maxExclusive') v.max = [text, kind === 'maxInclusive'];
    else if (kind in COUNTS && /^\s*\d+\s*$/.test(text)) v[COUNTS[kind as keyof typeof COUNTS]] = Number(text);
    else v.other = kind;
  }
  return v;
}

const need = (e: Element, name: string): IdsValue => {
  const c = kid(e, name);
  if (!c) throw new Broken('missing', name);
  return valueOf(c, name);
};
const maybe = (e: Element, name: string): IdsValue | undefined => {
  const c = kid(e, name);
  return c && valueOf(c, name);
};

function entityOf(e: Element): IdsEntity {
  const predefined = maybe(e, 'predefinedType');
  return { name: need(e, 'name'), ...(predefined ? { predefined } : {}) };
}

function facetOf(e: Element): IdsFacet {
  try {
    // 0.9까지의 꼴: 요구마다 횟수를 적었다. 1.0의 cardinality로 넘겨짚지 않는다
    for (const a of ['minOccurs', 'maxOccurs']) if (e.hasAttribute(a)) throw new Broken('setting', `${e.localName} ${a}`);
    const value = e.localName === 'partOf' ? undefined : maybe(e, 'value');
    const more = value ? { value } : {};
    switch (e.localName) {
      case 'entity':
        return { k: 'entity', ...entityOf(e) };
      case 'attribute':
        return { k: 'attribute', name: need(e, 'name'), ...more };
      case 'property': {
        const type = attrOf(e, 'dataType');
        if (type && type !== type.toUpperCase()) throw new Broken('case', type);
        return { k: 'property', set: need(e, 'propertySet'), name: need(e, 'baseName'), ...(type ? { type } : {}), ...more };
      }
      case 'classification':
        return { k: 'classification', system: need(e, 'system'), ...more };
      case 'material':
        return { k: 'material', ...more };
      case 'partOf': {
        const entity = kid(e, 'entity');
        if (!entity) throw new Broken('missing', 'entity');
        const relation = attrOf(e, 'relation');
        return { k: 'partOf', ...(relation ? { relation } : {}), entity: entityOf(entity) };
      }
    }
    throw new Broken('setting', e.localName);
  } catch (x) {
    if (!(x instanceof Broken)) throw x;
    return { k: 'broken', why: x.why, detail: x.detail };
  }
}

function needOf(e: Element): IdsNeed {
  const said = attrOf(e, 'cardinality') ?? 'required';
  const allowed = e.localName === 'entity' ? ['required'] : e.localName === 'partOf' ? ['required', 'prohibited'] : ['required', 'prohibited', 'optional'];
  const facet: IdsFacet = allowed.includes(said) ? facetOf(e) : { k: 'broken', why: 'setting', detail: `${e.localName} cardinality="${said}"` };
  const note = attrOf(e, 'instructions');
  return { ...facet, must: (allowed.includes(said) ? said : 'required') as IdsMust, ...(note ? { note } : {}) };
}

function specOf(e: Element): IdsSpec {
  const scope = kid(e, 'applicability');
  const wants = kid(e, 'requirements');
  const troubles: IdsTrouble[] = [];
  for (const a of ['minOccurs', 'maxOccurs']) if (e.hasAttribute(a)) troubles.push([-1, 'setting', `specification ${a}`]);
  // 정해진 짝은 셋뿐이다: 1·unbounded(있어야 함), 0·unbounded(있으면 대 봄), 0·0(있으면 안 됨)
  const [min, max] = [attrOf(scope, 'minOccurs') ?? (attrOf(scope, 'maxOccurs') === '0' ? '0' : '1'), attrOf(scope, 'maxOccurs') ?? 'unbounded'];
  const occurs = ({ '1 unbounded': 'required', '0 unbounded': 'optional', '0 0': 'prohibited' } as Record<string, IdsMust>)[`${min} ${max}`];
  if (!occurs) troubles.push([-1, 'setting', `minOccurs="${min}" maxOccurs="${max}"`]);
  const text = (name: string, from: Element | undefined = e): string | undefined => attrOf(from, name);
  const spec: IdsSpec = {
    name: text('name') ?? '',
    versions: (text('ifcVersion') ?? '').split(/\s+/).filter(Boolean),
    occurs: occurs ?? 'required',
    applies: [...(scope?.children ?? [])].map(facetOf),
    needs: [...(wants?.children ?? [])].map(needOf),
    troubles,
  };
  for (const [key, v] of [['identifier', text('identifier')], ['description', text('description')], ['instructions', text('instructions')], ['wants', text('description', wants)]] as const) if (v) spec[key] = v;
  return spec;
}

/** 파일 바이트 → 요구들. IDS가 아니면 IdsFileError */
export function readIds(bytes: Uint8Array): IdsFile {
  const root = parse(bytes)?.documentElement;
  if (!root) throw new IdsFileError('IDS 파일을 읽지 못했습니다(XML 꼴이 아닙니다).');
  if (root.localName !== 'ids' || root.namespaceURI !== IDS) throw new IdsFileError('buildingSMART IDS 1.0 파일이 아닙니다.');
  const info = kid(root, 'info');
  const file: IdsFile = { title: textOf(info, 'title'), specs: kids(kid(root, 'specifications'), 'specification').map(specOf) };
  for (const k of ['version', 'description', 'author', 'date', 'purpose', 'milestone'] as const) {
    const v = textOf(info, k);
    if (v) file[k] = v;
  }
  return file;
}
