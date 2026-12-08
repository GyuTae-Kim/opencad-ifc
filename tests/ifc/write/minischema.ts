/**
 * 쓰기 시험용 작은 스키마 표(대역). 실제 표(src/ifc/schema)가 오기 전까지 쓰기가 만지는 엔터티만 IFC2X3·IFC4·IFC4X3 공개 명세대로 적었다.
 * 속성 형은 쓰기가 보는 정도(글자 속성인지·선택인지)만 맞춘다
 */
import type { AttrDef, AttrType, BaseType, SchemaApi, SchemaTable } from '../../../src/contracts/schema';
import type { SchemaId } from '../../../src/contracts/ids';

/** [이름, 상위형, 속성들('?' = 선택, ':e' = 개체/목록 형)] */
type Def = [string, string | null, string];

const COMMON_TAIL: Def[] = [
  ['IFCPERSONANDORGANIZATION', null, 'ThePerson:e,TheOrganization:e,Roles?:e'],
  ['IFCAPPLICATION', null, 'ApplicationDeveloper:e,Version,ApplicationFullName,ApplicationIdentifier'],
];

const IFC2X3: Def[] = [
  ['IFCROOT', null, 'GlobalId,OwnerHistory:e,Name?,Description?'],
  ['IFCOBJECTDEFINITION', 'IFCROOT', ''],
  ['IFCOBJECT', 'IFCOBJECTDEFINITION', 'ObjectType?'],
  ['IFCPRODUCT', 'IFCOBJECT', 'ObjectPlacement?:e,Representation?:e'],
  ['IFCELEMENT', 'IFCPRODUCT', 'Tag?'],
  ['IFCBUILDINGELEMENT', 'IFCELEMENT', ''],
  ['IFCWALL', 'IFCBUILDINGELEMENT', ''],
  ['IFCWALLSTANDARDCASE', 'IFCWALL', ''],
  ['IFCDOOR', 'IFCBUILDINGELEMENT', 'OverallHeight?:e,OverallWidth?:e'],
  ['IFCSPATIALSTRUCTUREELEMENT', 'IFCPRODUCT', 'LongName?,CompositionType:e'],
  ['IFCBUILDINGSTOREY', 'IFCSPATIALSTRUCTUREELEMENT', 'Elevation?:e'],
  ['IFCPROJECT', 'IFCOBJECT', 'LongName?,Phase?,RepresentationContexts:e,UnitsInContext:e'],
  ['IFCPROPERTYDEFINITION', 'IFCROOT', ''],
  ['IFCPROPERTYSETDEFINITION', 'IFCPROPERTYDEFINITION', ''],
  ['IFCPROPERTYSET', 'IFCPROPERTYSETDEFINITION', 'HasProperties:e'],
  ['IFCTYPEOBJECT', 'IFCOBJECTDEFINITION', 'ApplicableOccurrence?,HasPropertySets?:e'],
  ['IFCTYPEPRODUCT', 'IFCTYPEOBJECT', 'RepresentationMaps?:e,Tag?'],
  ['IFCELEMENTTYPE', 'IFCTYPEPRODUCT', 'ElementType?'],
  ['IFCBUILDINGELEMENTTYPE', 'IFCELEMENTTYPE', ''],
  ['IFCWALLTYPE', 'IFCBUILDINGELEMENTTYPE', 'PredefinedType:e'],
  ['IFCRELATIONSHIP', 'IFCROOT', ''],
  ['IFCRELDEFINES', 'IFCRELATIONSHIP', 'RelatedObjects:e'],
  ['IFCRELDEFINESBYPROPERTIES', 'IFCRELDEFINES', 'RelatingPropertyDefinition:e'],
  ['IFCRELDEFINESBYTYPE', 'IFCRELDEFINES', 'RelatingType:e'],
  ['IFCRELASSOCIATES', 'IFCRELATIONSHIP', 'RelatedObjects:e'],
  ['IFCRELASSOCIATESCLASSIFICATION', 'IFCRELASSOCIATES', 'RelatingClassification:e'],
  ['IFCPROPERTY', null, 'Name,Description?'],
  ['IFCSIMPLEPROPERTY', 'IFCPROPERTY', ''],
  ['IFCPROPERTYSINGLEVALUE', 'IFCSIMPLEPROPERTY', 'NominalValue?:e,Unit?:e'],
  ['IFCPROPERTYENUMERATEDVALUE', 'IFCSIMPLEPROPERTY', 'EnumerationValues:e,EnumerationReference?:e'],
  ['IFCEXTERNALREFERENCE', null, 'Location?,ItemReference?,Name?'],
  ['IFCCLASSIFICATIONREFERENCE', 'IFCEXTERNALREFERENCE', 'ReferencedSource?:e'],
  ['IFCCLASSIFICATION', null, 'Source,Edition,EditionDate?:e,Name'],
  ['IFCOWNERHISTORY', null, 'OwningUser:e,OwningApplication:e,State?:e,ChangeAction:e,LastModifiedDate?:e,LastModifyingUser?:e,LastModifyingApplication?:e,CreationDate:e'],
  ['IFCPERSON', null, 'Id?,FamilyName?,GivenName?,MiddleNames?:e,PrefixTitles?:e,SuffixTitles?:e,Roles?:e,Addresses?:e'],
  ['IFCORGANIZATION', null, 'Id?,Name,Description?,Roles?:e,Addresses?:e'],
  ...COMMON_TAIL,
];

const IFC4: Def[] = [
  ['IFCROOT', null, 'GlobalId,OwnerHistory?:e,Name?,Description?'],
  ['IFCOBJECTDEFINITION', 'IFCROOT', ''],
  ['IFCOBJECT', 'IFCOBJECTDEFINITION', 'ObjectType?'],
  ['IFCPRODUCT', 'IFCOBJECT', 'ObjectPlacement?:e,Representation?:e'],
  ['IFCELEMENT', 'IFCPRODUCT', 'Tag?'],
  ['IFCBUILDINGELEMENT', 'IFCELEMENT', ''],
  ['IFCWALL', 'IFCBUILDINGELEMENT', 'PredefinedType?:e'],
  ['IFCWALLSTANDARDCASE', 'IFCWALL', ''],
  ['IFCDOOR', 'IFCBUILDINGELEMENT', 'OverallHeight?:e,OverallWidth?:e,PredefinedType?:e,OperationType?:e,UserDefinedOperationType?'],
  ['IFCSPATIALELEMENT', 'IFCPRODUCT', 'LongName?'],
  ['IFCSPATIALSTRUCTUREELEMENT', 'IFCSPATIALELEMENT', 'CompositionType?:e'],
  ['IFCBUILDINGSTOREY', 'IFCSPATIALSTRUCTUREELEMENT', 'Elevation?:e'],
  ['IFCCONTEXT', 'IFCOBJECTDEFINITION', 'ObjectType?,LongName?,Phase?,RepresentationContexts?:e,UnitsInContext?:e'],
  ['IFCPROJECT', 'IFCCONTEXT', ''],
  ['IFCPROPERTYDEFINITION', 'IFCROOT', ''],
  ['IFCPROPERTYSETDEFINITION', 'IFCPROPERTYDEFINITION', ''],
  ['IFCPROPERTYSET', 'IFCPROPERTYSETDEFINITION', 'HasProperties:e'],
  ['IFCTYPEOBJECT', 'IFCOBJECTDEFINITION', 'ApplicableOccurrence?,HasPropertySets?:e'],
  ['IFCTYPEPRODUCT', 'IFCTYPEOBJECT', 'RepresentationMaps?:e,Tag?'],
  ['IFCELEMENTTYPE', 'IFCTYPEPRODUCT', 'ElementType?'],
  ['IFCBUILDINGELEMENTTYPE', 'IFCELEMENTTYPE', ''],
  ['IFCWALLTYPE', 'IFCBUILDINGELEMENTTYPE', 'PredefinedType:e'],
  ['IFCRELATIONSHIP', 'IFCROOT', ''],
  ['IFCRELDEFINES', 'IFCRELATIONSHIP', ''],
  ['IFCRELDEFINESBYPROPERTIES', 'IFCRELDEFINES', 'RelatedObjects:e,RelatingPropertyDefinition:e'],
  ['IFCRELDEFINESBYTYPE', 'IFCRELDEFINES', 'RelatedObjects:e,RelatingType:e'],
  ['IFCRELASSOCIATES', 'IFCRELATIONSHIP', 'RelatedObjects:e'],
  ['IFCRELASSOCIATESCLASSIFICATION', 'IFCRELASSOCIATES', 'RelatingClassification:e'],
  ['IFCPROPERTYABSTRACTION', null, ''],
  ['IFCPROPERTY', 'IFCPROPERTYABSTRACTION', 'Name,Description?'],
  ['IFCSIMPLEPROPERTY', 'IFCPROPERTY', ''],
  ['IFCPROPERTYSINGLEVALUE', 'IFCSIMPLEPROPERTY', 'NominalValue?:e,Unit?:e'],
  ['IFCPROPERTYENUMERATEDVALUE', 'IFCSIMPLEPROPERTY', 'EnumerationValues?:e,EnumerationReference?:e'],
  ['IFCEXTERNALREFERENCE', null, 'Location?,Identification?,Name?'],
  ['IFCCLASSIFICATIONREFERENCE', 'IFCEXTERNALREFERENCE', 'ReferencedSource?:e,Description?,Sort?'],
  ['IFCEXTERNALINFORMATION', null, ''],
  ['IFCCLASSIFICATION', 'IFCEXTERNALINFORMATION', 'Source?,Edition?,EditionDate?,Name,Description?,Location?,ReferenceTokens?:e'],
  ['IFCOWNERHISTORY', null, 'OwningUser:e,OwningApplication:e,State?:e,ChangeAction?:e,LastModifiedDate?:e,LastModifyingUser?:e,LastModifyingApplication?:e,CreationDate:e'],
  ['IFCPERSON', null, 'Identification?,FamilyName?,GivenName?,MiddleNames?:e,PrefixTitles?:e,SuffixTitles?:e,Roles?:e,Addresses?:e'],
  ['IFCORGANIZATION', null, 'Identification?,Name,Description?,Roles?:e,Addresses?:e'],
  ...COMMON_TAIL,
];

/** IFC4X3: IfcBuildingElement → IfcBuiltElement, IfcProperty.Description → Specification, IfcClassification.Location → Specification */
const IFC4X3: Def[] = IFC4.map(([n, p, a]): Def => {
  if (n === 'IFCBUILDINGELEMENT') return ['IFCBUILTELEMENT', p, a];
  if (n === 'IFCBUILDINGELEMENTTYPE') return ['IFCBUILTELEMENTTYPE', p, a];
  if (p === 'IFCBUILDINGELEMENT') return [n, 'IFCBUILTELEMENT', a];
  if (p === 'IFCBUILDINGELEMENTTYPE') return [n, 'IFCBUILTELEMENTTYPE', a];
  if (n === 'IFCPROPERTY') return [n, p, 'Name,Specification?'];
  if (n === 'IFCCLASSIFICATION') return [n, p, 'Source?,Edition?,EditionDate?,Name,Description?,Specification?,ReferenceTokens?:e'];
  return [n, p, a];
});

const DEFINED: [string, BaseType][] = [
  ['IFCLABEL', 'STRING'],
  ['IFCTEXT', 'STRING'],
  ['IFCIDENTIFIER', 'STRING'],
  ['IFCBOOLEAN', 'BOOLEAN'],
  ['IFCLOGICAL', 'LOGICAL'],
  ['IFCREAL', 'REAL'],
  ['IFCINTEGER', 'INTEGER'],
  ['IFCLENGTHMEASURE', 'REAL'],
  ['IFCPOSITIVELENGTHMEASURE', 'REAL'],
  ['IFCAREAMEASURE', 'REAL'],
  ['IFCVOLUMEMEASURE', 'REAL'],
  ['IFCCOUNTMEASURE', 'NUMBER'],
  ['IFCTIMESTAMP', 'INTEGER'],
  ['IFCTHERMALTRANSMITTANCEMEASURE', 'REAL'],
  ['IFCNORMALISEDRATIOMEASURE', 'REAL'],
];

function parseAttrs(spec: string): AttrDef[] {
  if (!spec) return [];
  return spec.split(',').map((s) => {
    const entity = s.endsWith(':e');
    const body = entity ? s.slice(0, -2) : s;
    const optional = body.endsWith('?');
    const name = optional ? body.slice(0, -1) : body;
    const type: AttrType = entity ? { k: 'entity', name: 'IFCROOT' } : { k: 'defined', name: 'IFCLABEL' };
    return { name, type, optional };
  });
}

const cache = new Map<SchemaId, SchemaApi>();

export function miniSchema(id: SchemaId): SchemaApi {
  const hit = cache.get(id);
  if (hit) return hit;
  const defs = id === 'IFC2X3' ? IFC2X3 : id === 'IFC4' ? IFC4 : IFC4X3;
  const names = defs.map((d) => d[0]);
  const index = new Map(names.map((n, i) => [n, i]));
  const parent = new Int16Array(defs.length).fill(-1);
  const own = defs.map((d) => parseAttrs(d[2]));
  defs.forEach((d, i) => {
    if (d[1]) parent[i] = index.get(d[1]) ?? -1;
  });
  const attrs: AttrDef[][] = defs.map((_, i) => {
    const chain: number[] = [];
    for (let t = i; t >= 0; t = parent[t]!) chain.unshift(t);
    return chain.flatMap((t) => own[t]!);
  });
  const table: SchemaTable = {
    id,
    names,
    // 화면 표기는 쓰기가 보지 않으므로 대문자 이름 그대로
    display: names,
    parent,
    abstract: new Uint8Array(defs.length),
    attrs,
    defined: new Map(DEFINED),
    enums: new Map(),
    selects: new Map(),
  };
  const isSubtype = (t: number, of: number) => {
    for (let x = t; x >= 0; x = parent[x]!) if (x === of) return true;
    return false;
  };
  const api: SchemaApi = {
    table,
    code: (name) => index.get(name.toUpperCase()) ?? -1,
    isSubtype,
    attrIndex: (t, name) => (t < 0 ? -1 : attrs[t]!.findIndex((a) => a.name.toLowerCase() === name.toLowerCase())),
    subtypes: (t) => names.map((_, i) => i).filter((i) => isSubtype(i, t)),
  };
  cache.set(id, api);
  return api;
}
