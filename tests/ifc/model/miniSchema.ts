/**
 * 시험용 작은 스키마 표(contracts SchemaTable). 모델 시험이 쓰는 엔터티만 IFC2X3·IFC4·IFC4X3 공개 명세(buildingSMART)의
 * 속성 이름·순서대로 손으로 적었다. 실제 표는 src/ifc/schema(A)가 생성한다 — 통합 때 리드가 바꾼다.
 *
 * 줄 꼴: [엔터티, 상위형, '속성:형 …', 추상?]. 형 앞 'L:'·'S:'는 LIST·SET, 끝 '?'는 OPTIONAL.
 */
import type { AttrDef, AttrType, BaseType, SchemaApi, SchemaId, SchemaTable } from '../../../src/contracts';

type Def = [name: string, parent: string | null, attrs: string, abstract?: 1];

const ROOT = 'GlobalId:IfcGloballyUniqueId OwnerHistory:IfcOwnerHistory? Name:IfcLabel? Description:IfcText?';
const ROOT2X3 = 'GlobalId:IfcGloballyUniqueId OwnerHistory:IfcOwnerHistory Name:IfcLabel? Description:IfcText?';

/** 판본 사이에 같은 것(단위·사람·형상 자원·표현) */
const COMMON: Def[] = [
  ['IfcNamedUnit', null, 'Dimensions:IfcDimensionalExponents UnitType:IfcUnitEnum', 1],
  ['IfcSIUnit', 'IfcNamedUnit', 'Prefix:IfcSIPrefix? Name:IfcSIUnitName'],
  ['IfcConversionBasedUnit', 'IfcNamedUnit', 'Name:IfcLabel ConversionFactor:IfcMeasureWithUnit'],
  ['IfcDerivedUnit', null, 'Elements:S:IfcDerivedUnitElement UnitType:IfcDerivedUnitEnum UserDefinedType:IfcLabel?'],
  ['IfcDerivedUnitElement', null, 'Unit:IfcNamedUnit Exponent:INTEGER'],
  [
    'IfcDimensionalExponents',
    null,
    'LengthExponent:INTEGER MassExponent:INTEGER TimeExponent:INTEGER ElectricCurrentExponent:INTEGER ThermodynamicTemperatureExponent:INTEGER AmountOfSubstanceExponent:INTEGER LuminousIntensityExponent:INTEGER',
  ],
  ['IfcMeasureWithUnit', null, 'ValueComponent:IfcValue UnitComponent:IfcUnit'],
  ['IfcUnitAssignment', null, 'Units:S:IfcUnit'],
  [
    'IfcOwnerHistory',
    null,
    'OwningUser:IfcPersonAndOrganization OwningApplication:IfcApplication State:IfcStateEnum? ChangeAction:IfcChangeActionEnum? LastModifiedDate:IfcTimeStamp? LastModifyingUser:IfcPersonAndOrganization? LastModifyingApplication:IfcApplication? CreationDate:IfcTimeStamp',
  ],
  ['IfcApplication', null, 'ApplicationDeveloper:IfcOrganization Version:IfcLabel ApplicationFullName:IfcLabel ApplicationIdentifier:IfcIdentifier'],
  ['IfcPersonAndOrganization', null, 'ThePerson:IfcPerson TheOrganization:IfcOrganization Roles:L:IfcActorRole?'],
  ['IfcRepresentationContext', null, 'ContextIdentifier:IfcLabel? ContextType:IfcLabel?', 1],
  [
    'IfcGeometricRepresentationContext',
    'IfcRepresentationContext',
    'CoordinateSpaceDimension:IfcDimensionCount Precision:IfcReal? WorldCoordinateSystem:IfcAxis2Placement TrueNorth:IfcDirection?',
  ],
  ['IfcRepresentationItem', null, '', 1],
  ['IfcGeometricRepresentationItem', 'IfcRepresentationItem', '', 1],
  ['IfcCartesianPoint', 'IfcGeometricRepresentationItem', 'Coordinates:L:IfcLengthMeasure'],
  ['IfcDirection', 'IfcGeometricRepresentationItem', 'DirectionRatios:L:IfcReal'],
  ['IfcAxis2Placement3D', 'IfcGeometricRepresentationItem', 'Location:IfcCartesianPoint Axis:IfcDirection? RefDirection:IfcDirection?'],
  ['IfcAxis2Placement2D', 'IfcGeometricRepresentationItem', 'Location:IfcCartesianPoint RefDirection:IfcDirection?'],
  ['IfcProfileDef', null, 'ProfileType:IfcProfileTypeEnum ProfileName:IfcLabel?', 1],
  ['IfcRectangleProfileDef', 'IfcParameterizedProfileDef', 'XDim:IfcPositiveLengthMeasure YDim:IfcPositiveLengthMeasure'],
  ['IfcSolidModel', 'IfcGeometricRepresentationItem', '', 1],
  ['IfcExtrudedAreaSolid', 'IfcSweptAreaSolid', 'ExtrudedDirection:IfcDirection Depth:IfcPositiveLengthMeasure'],
  ['IfcMappedItem', 'IfcRepresentationItem', 'MappingSource:IfcRepresentationMap MappingTarget:IfcCartesianTransformationOperator'],
  ['IfcRepresentationMap', null, 'MappingOrigin:IfcAxis2Placement MappedRepresentation:IfcRepresentation'],
  [
    'IfcCartesianTransformationOperator',
    'IfcGeometricRepresentationItem',
    'Axis1:IfcDirection? Axis2:IfcDirection? LocalOrigin:IfcCartesianPoint Scale:IfcReal?',
    1,
  ],
  ['IfcCartesianTransformationOperator3D', 'IfcCartesianTransformationOperator', 'Axis3:IfcDirection?'],
  [
    'IfcRepresentation',
    null,
    'ContextOfItems:IfcRepresentationContext RepresentationIdentifier:IfcLabel? RepresentationType:IfcLabel? Items:S:IfcRepresentationItem',
    1,
  ],
  ['IfcShapeModel', 'IfcRepresentation', '', 1],
  ['IfcShapeRepresentation', 'IfcShapeModel', ''],
  ['IfcProductRepresentation', null, 'Name:IfcLabel? Description:IfcText? Representations:L:IfcRepresentation', 1],
  ['IfcProductDefinitionShape', 'IfcProductRepresentation', ''],
  ['IfcPresentationLayerAssignment', null, 'Name:IfcLabel Description:IfcText? AssignedItems:S:IfcLayeredItem Identifier:IfcIdentifier?'],
  ['IfcRelationship', 'IfcRoot', '', 1],
  ['IfcRelConnects', 'IfcRelationship', '', 1],
  ['IfcRelFillsElement', 'IfcRelConnects', 'RelatingOpeningElement:IfcOpeningElement RelatedBuildingElement:IfcElement'],
  ['IfcPropertyDefinition', 'IfcRoot', '', 1],
  ['IfcPropertySetDefinition', 'IfcPropertyDefinition', '', 1],
  ['IfcPropertySet', 'IfcPropertySetDefinition', 'HasProperties:S:IfcProperty'],
  ['IfcSimpleProperty', 'IfcProperty', '', 1],
  ['IfcPropertySingleValue', 'IfcSimpleProperty', 'NominalValue:IfcValue? Unit:IfcUnit?'],
  ['IfcComplexProperty', 'IfcProperty', 'UsageName:IfcIdentifier HasProperties:S:IfcProperty'],
  ['IfcPhysicalQuantity', null, 'Name:IfcLabel Description:IfcText?', 1],
  ['IfcPhysicalSimpleQuantity', 'IfcPhysicalQuantity', 'Unit:IfcNamedUnit?', 1],
  ['IfcObjectDefinition', 'IfcRoot', '', 1],
  ['IfcObject', 'IfcObjectDefinition', 'ObjectType:IfcLabel?', 1],
  ['IfcProduct', 'IfcObject', 'ObjectPlacement:IfcObjectPlacement? Representation:IfcProductRepresentation?', 1],
  ['IfcElement', 'IfcProduct', 'Tag:IfcIdentifier?', 1],
  ['IfcFeatureElement', 'IfcElement', '', 1],
  ['IfcFeatureElementSubtraction', 'IfcFeatureElement', '', 1],
  ['IfcPort', 'IfcProduct', '', 1],
  ['IfcTypeObject', 'IfcObjectDefinition', 'ApplicableOccurrence:IfcIdentifier? HasPropertySets:S:IfcPropertySetDefinition?'],
  ['IfcTypeProduct', 'IfcTypeObject', 'RepresentationMaps:L:IfcRepresentationMap? Tag:IfcLabel?'],
  ['IfcElementType', 'IfcTypeProduct', 'ElementType:IfcLabel?', 1],
];

const IFC4: Def[] = [
  ['IfcRoot', null, ROOT, 1],
  ...COMMON,
  ['IfcConversionBasedUnitWithOffset', 'IfcConversionBasedUnit', 'ConversionOffset:IfcReal'],
  // IFC4에서 Position이 OPTIONAL이 됐다
  ['IfcParameterizedProfileDef', 'IfcProfileDef', 'Position:IfcAxis2Placement2D?', 1],
  ['IfcSweptAreaSolid', 'IfcSolidModel', 'SweptArea:IfcProfileDef Position:IfcAxis2Placement3D?', 1],
  ['IfcMonetaryUnit', null, 'Currency:IfcLabel'],
  [
    'IfcPerson',
    null,
    'Identification:IfcIdentifier? FamilyName:IfcLabel? GivenName:IfcLabel? MiddleNames:L:IfcLabel? PrefixTitles:L:IfcLabel? SuffixTitles:L:IfcLabel? Roles:L:IfcActorRole? Addresses:L:IfcAddress?',
  ],
  ['IfcOrganization', null, 'Identification:IfcIdentifier? Name:IfcLabel Description:IfcText? Roles:L:IfcActorRole? Addresses:L:IfcAddress?'],
  [
    'IfcContext',
    'IfcObjectDefinition',
    'ObjectType:IfcLabel? LongName:IfcLabel? Phase:IfcLabel? RepresentationContexts:S:IfcRepresentationContext? UnitsInContext:IfcUnitAssignment?',
    1,
  ],
  ['IfcProject', 'IfcContext', ''],
  ['IfcSpatialElement', 'IfcProduct', 'LongName:IfcLabel?', 1],
  ['IfcSpatialStructureElement', 'IfcSpatialElement', 'CompositionType:IfcElementCompositionEnum?', 1],
  [
    'IfcSite',
    'IfcSpatialStructureElement',
    'RefLatitude:IfcCompoundPlaneAngleMeasure? RefLongitude:IfcCompoundPlaneAngleMeasure? RefElevation:IfcLengthMeasure? LandTitleNumber:IfcLabel? SiteAddress:IfcPostalAddress?',
  ],
  ['IfcBuilding', 'IfcSpatialStructureElement', 'ElevationOfRefHeight:IfcLengthMeasure? ElevationOfTerrain:IfcLengthMeasure? BuildingAddress:IfcPostalAddress?'],
  ['IfcBuildingStorey', 'IfcSpatialStructureElement', 'Elevation:IfcLengthMeasure?'],
  ['IfcSpace', 'IfcSpatialStructureElement', 'PredefinedType:IfcSpaceTypeEnum? ElevationWithFlooring:IfcLengthMeasure?'],
  ['IfcBuildingElement', 'IfcElement', '', 1],
  ['IfcWall', 'IfcBuildingElement', 'PredefinedType:IfcWallTypeEnum?'],
  ['IfcWallStandardCase', 'IfcWall', ''],
  [
    'IfcDoor',
    'IfcBuildingElement',
    'OverallHeight:IfcPositiveLengthMeasure? OverallWidth:IfcPositiveLengthMeasure? PredefinedType:IfcDoorTypeEnum? OperationType:IfcDoorTypeOperationEnum? UserDefinedOperationType:IfcLabel?',
  ],
  ['IfcSlab', 'IfcBuildingElement', 'PredefinedType:IfcSlabTypeEnum?'],
  ['IfcBeam', 'IfcBuildingElement', 'PredefinedType:IfcBeamTypeEnum?'],
  ['IfcBuildingElementProxy', 'IfcBuildingElement', 'PredefinedType:IfcBuildingElementProxyTypeEnum?'],
  ['IfcOpeningElement', 'IfcFeatureElementSubtraction', 'PredefinedType:IfcOpeningElementTypeEnum?'],
  ['IfcBuildingElementType', 'IfcElementType', '', 1],
  ['IfcWallType', 'IfcBuildingElementType', 'PredefinedType:IfcWallTypeEnum'],
  ['IfcRelDecomposes', 'IfcRelationship', '', 1],
  ['IfcRelAggregates', 'IfcRelDecomposes', 'RelatingObject:IfcObjectDefinition RelatedObjects:S:IfcObjectDefinition'],
  ['IfcRelNests', 'IfcRelDecomposes', 'RelatingObject:IfcObjectDefinition RelatedObjects:L:IfcObjectDefinition'],
  ['IfcRelVoidsElement', 'IfcRelDecomposes', 'RelatingBuildingElement:IfcElement RelatedOpeningElement:IfcFeatureElementSubtraction'],
  ['IfcRelContainedInSpatialStructure', 'IfcRelConnects', 'RelatedElements:S:IfcProduct RelatingStructure:IfcSpatialElement'],
  ['IfcRelDefines', 'IfcRelationship', '', 1],
  ['IfcRelDefinesByProperties', 'IfcRelDefines', 'RelatedObjects:S:IfcObjectDefinition RelatingPropertyDefinition:IfcPropertySetDefinitionSelect'],
  ['IfcRelDefinesByType', 'IfcRelDefines', 'RelatedObjects:S:IfcObject RelatingType:IfcTypeObject'],
  ['IfcRelAssociates', 'IfcRelationship', 'RelatedObjects:S:IfcDefinitionSelect', 1],
  ['IfcRelAssociatesMaterial', 'IfcRelAssociates', 'RelatingMaterial:IfcMaterialSelect'],
  ['IfcRelAssociatesClassification', 'IfcRelAssociates', 'RelatingClassification:IfcClassificationSelect'],
  ['IfcQuantitySet', 'IfcPropertySetDefinition', '', 1],
  ['IfcElementQuantity', 'IfcQuantitySet', 'MethodOfMeasurement:IfcLabel? Quantities:S:IfcPhysicalQuantity'],
  ['IfcPropertyAbstraction', null, '', 1],
  ['IfcProperty', 'IfcPropertyAbstraction', 'Name:IfcIdentifier Description:IfcText?', 1],
  ['IfcPropertyEnumeratedValue', 'IfcSimpleProperty', 'EnumerationValues:L:IfcValue? EnumerationReference:IfcPropertyEnumeration?'],
  ['IfcPropertyBoundedValue', 'IfcSimpleProperty', 'UpperBoundValue:IfcValue? LowerBoundValue:IfcValue? Unit:IfcUnit? SetPointValue:IfcValue?'],
  ['IfcPropertyListValue', 'IfcSimpleProperty', 'ListValues:L:IfcValue? Unit:IfcUnit?'],
  [
    'IfcPropertyTableValue',
    'IfcSimpleProperty',
    'DefiningValues:L:IfcValue? DefinedValues:L:IfcValue? Expression:IfcText? DefiningUnit:IfcUnit? DefinedUnit:IfcUnit? CurveInterpolation:IfcCurveInterpolationEnum?',
  ],
  ['IfcPropertyReferenceValue', 'IfcSimpleProperty', 'UsageName:IfcText? PropertyReference:IfcObjectReferenceSelect?'],
  ['IfcQuantityLength', 'IfcPhysicalSimpleQuantity', 'LengthValue:IfcLengthMeasure Formula:IfcLabel?'],
  ['IfcQuantityArea', 'IfcPhysicalSimpleQuantity', 'AreaValue:IfcAreaMeasure Formula:IfcLabel?'],
  ['IfcQuantityVolume', 'IfcPhysicalSimpleQuantity', 'VolumeValue:IfcVolumeMeasure Formula:IfcLabel?'],
  ['IfcQuantityCount', 'IfcPhysicalSimpleQuantity', 'CountValue:IfcCountMeasure Formula:IfcLabel?'],
  ['IfcQuantityWeight', 'IfcPhysicalSimpleQuantity', 'WeightValue:IfcMassMeasure Formula:IfcLabel?'],
  ['IfcQuantityTime', 'IfcPhysicalSimpleQuantity', 'TimeValue:IfcTimeMeasure Formula:IfcLabel?'],
  ['IfcMaterialDefinition', null, '', 1],
  ['IfcMaterial', 'IfcMaterialDefinition', 'Name:IfcLabel Description:IfcText? Category:IfcLabel?'],
  [
    'IfcMaterialLayer',
    'IfcMaterialDefinition',
    'Material:IfcMaterial? LayerThickness:IfcNonNegativeLengthMeasure IsVentilated:IfcLogical? Name:IfcLabel? Description:IfcText? Category:IfcLabel? Priority:IfcInteger?',
  ],
  ['IfcMaterialLayerSet', 'IfcMaterialDefinition', 'MaterialLayers:L:IfcMaterialLayer LayerSetName:IfcLabel? Description:IfcText?'],
  [
    'IfcMaterialProfile',
    'IfcMaterialDefinition',
    'Name:IfcLabel? Description:IfcText? Material:IfcMaterial? Profile:IfcProfileDef Priority:IfcInteger? Category:IfcLabel?',
  ],
  [
    'IfcMaterialProfileSet',
    'IfcMaterialDefinition',
    'Name:IfcLabel? Description:IfcText? MaterialProfiles:L:IfcMaterialProfile CompositeProfile:IfcCompositeProfileDef?',
  ],
  [
    'IfcMaterialConstituent',
    'IfcMaterialDefinition',
    'Name:IfcLabel? Description:IfcText? Material:IfcMaterial Fraction:IfcNormalisedRatioMeasure? Category:IfcLabel?',
  ],
  ['IfcMaterialConstituentSet', 'IfcMaterialDefinition', 'Name:IfcLabel? Description:IfcText? MaterialConstituents:S:IfcMaterialConstituent?'],
  ['IfcMaterialUsageDefinition', null, '', 1],
  [
    'IfcMaterialLayerSetUsage',
    'IfcMaterialUsageDefinition',
    'ForLayerSet:IfcMaterialLayerSet LayerSetDirection:IfcLayerSetDirectionEnum DirectionSense:IfcDirectionSenseEnum OffsetFromReferenceLine:IfcLengthMeasure ReferenceExtent:IfcPositiveLengthMeasure?',
  ],
  [
    'IfcMaterialProfileSetUsage',
    'IfcMaterialUsageDefinition',
    'ForProfileSet:IfcMaterialProfileSet CardinalPoint:IfcCardinalPointReference? ReferenceExtent:IfcPositiveLengthMeasure?',
  ],
  ['IfcMaterialList', null, 'Materials:L:IfcMaterial'],
  ['IfcExternalReference', null, 'Location:IfcURIReference? Identification:IfcIdentifier? Name:IfcLabel?', 1],
  ['IfcClassificationReference', 'IfcExternalReference', 'ReferencedSource:IfcClassificationReferenceSelect? Description:IfcText? Sort:IfcIdentifier?'],
  ['IfcExternalInformation', null, '', 1],
  [
    'IfcClassification',
    'IfcExternalInformation',
    'Source:IfcLabel? Edition:IfcLabel? EditionDate:IfcDate? Name:IfcLabel Description:IfcText? Location:IfcURIReference? ReferenceTokens:L:IfcIdentifier?',
  ],
];

/** IFC2X3: IfcContext·IfcSpatialElement가 없고, 분해 관계가 IfcRelDecomposes에 속성을 둔다 */
const IFC2X3: Def[] = [
  ['IfcRoot', null, ROOT2X3, 1],
  ...COMMON,
  ['IfcMonetaryUnit', null, 'Currency:IfcCurrencyEnum'],
  ['IfcParameterizedProfileDef', 'IfcProfileDef', 'Position:IfcAxis2Placement2D', 1],
  ['IfcSweptAreaSolid', 'IfcSolidModel', 'SweptArea:IfcProfileDef Position:IfcAxis2Placement3D', 1],
  [
    'IfcPerson',
    null,
    'Id:IfcIdentifier? FamilyName:IfcLabel? GivenName:IfcLabel? MiddleNames:L:IfcLabel? PrefixTitles:L:IfcLabel? SuffixTitles:L:IfcLabel? Roles:L:IfcActorRole? Addresses:L:IfcAddress?',
  ],
  ['IfcOrganization', null, 'Id:IfcIdentifier? Name:IfcLabel Description:IfcText? Roles:L:IfcActorRole? Addresses:L:IfcAddress?'],
  [
    'IfcProject',
    'IfcObject',
    'LongName:IfcLabel? Phase:IfcLabel? RepresentationContexts:S:IfcRepresentationContext UnitsInContext:IfcUnitAssignment',
  ],
  ['IfcSpatialStructureElement', 'IfcProduct', 'LongName:IfcLabel? CompositionType:IfcElementCompositionEnum', 1],
  [
    'IfcSite',
    'IfcSpatialStructureElement',
    'RefLatitude:IfcCompoundPlaneAngleMeasure? RefLongitude:IfcCompoundPlaneAngleMeasure? RefElevation:IfcLengthMeasure? LandTitleNumber:IfcLabel? SiteAddress:IfcPostalAddress?',
  ],
  ['IfcBuilding', 'IfcSpatialStructureElement', 'ElevationOfRefHeight:IfcLengthMeasure? ElevationOfTerrain:IfcLengthMeasure? BuildingAddress:IfcPostalAddress?'],
  ['IfcBuildingStorey', 'IfcSpatialStructureElement', 'Elevation:IfcLengthMeasure?'],
  ['IfcSpace', 'IfcSpatialStructureElement', 'InteriorOrExteriorSpace:IfcInternalOrExternalEnum ElevationWithFlooring:IfcLengthMeasure?'],
  ['IfcBuildingElement', 'IfcElement', '', 1],
  ['IfcWall', 'IfcBuildingElement', ''],
  ['IfcWallStandardCase', 'IfcWall', ''],
  ['IfcDoor', 'IfcBuildingElement', 'OverallHeight:IfcPositiveLengthMeasure? OverallWidth:IfcPositiveLengthMeasure?'],
  ['IfcSlab', 'IfcBuildingElement', 'PredefinedType:IfcSlabTypeEnum?'],
  ['IfcBuildingElementProxy', 'IfcBuildingElement', 'CompositionType:IfcElementCompositionEnum?'],
  ['IfcOpeningElement', 'IfcFeatureElementSubtraction', ''],
  ['IfcBuildingElementType', 'IfcElementType', '', 1],
  ['IfcWallType', 'IfcBuildingElementType', 'PredefinedType:IfcWallTypeEnum'],
  ['IfcRelDecomposes', 'IfcRelationship', 'RelatingObject:IfcObjectDefinition RelatedObjects:S:IfcObjectDefinition', 1],
  ['IfcRelAggregates', 'IfcRelDecomposes', ''],
  ['IfcRelNests', 'IfcRelDecomposes', ''],
  ['IfcRelVoidsElement', 'IfcRelConnects', 'RelatingBuildingElement:IfcElement RelatedOpeningElement:IfcFeatureElementSubtraction'],
  ['IfcRelContainedInSpatialStructure', 'IfcRelConnects', 'RelatedElements:S:IfcProduct RelatingStructure:IfcSpatialStructureElement'],
  ['IfcRelDefines', 'IfcRelationship', 'RelatedObjects:S:IfcObject', 1],
  ['IfcRelDefinesByProperties', 'IfcRelDefines', 'RelatingPropertyDefinition:IfcPropertySetDefinition'],
  ['IfcRelDefinesByType', 'IfcRelDefines', 'RelatingType:IfcTypeObject'],
  ['IfcRelAssociates', 'IfcRelationship', 'RelatedObjects:S:IfcRoot', 1],
  ['IfcRelAssociatesMaterial', 'IfcRelAssociates', 'RelatingMaterial:IfcMaterialSelect'],
  ['IfcRelAssociatesClassification', 'IfcRelAssociates', 'RelatingClassification:IfcClassificationNotationSelect'],
  ['IfcElementQuantity', 'IfcPropertySetDefinition', 'MethodOfMeasurement:IfcLabel? Quantities:S:IfcPhysicalQuantity'],
  ['IfcProperty', null, 'Name:IfcIdentifier Description:IfcText?', 1],
  ['IfcPropertyEnumeratedValue', 'IfcSimpleProperty', 'EnumerationValues:L:IfcValue EnumerationReference:IfcPropertyEnumeration?'],
  ['IfcPropertyBoundedValue', 'IfcSimpleProperty', 'UpperBoundValue:IfcValue? LowerBoundValue:IfcValue? Unit:IfcUnit?'],
  ['IfcPropertyListValue', 'IfcSimpleProperty', 'ListValues:L:IfcValue Unit:IfcUnit?'],
  [
    'IfcPropertyTableValue',
    'IfcSimpleProperty',
    'DefiningValues:L:IfcValue DefinedValues:L:IfcValue Expression:IfcText? DefiningUnit:IfcUnit? DefinedUnit:IfcUnit?',
  ],
  ['IfcPropertyReferenceValue', 'IfcSimpleProperty', 'UsageName:IfcLabel? PropertyReference:IfcObjectReferenceSelect'],
  ['IfcQuantityLength', 'IfcPhysicalSimpleQuantity', 'LengthValue:IfcLengthMeasure'],
  ['IfcQuantityArea', 'IfcPhysicalSimpleQuantity', 'AreaValue:IfcAreaMeasure'],
  ['IfcQuantityVolume', 'IfcPhysicalSimpleQuantity', 'VolumeValue:IfcVolumeMeasure'],
  ['IfcQuantityCount', 'IfcPhysicalSimpleQuantity', 'CountValue:IfcCountMeasure'],
  ['IfcQuantityWeight', 'IfcPhysicalSimpleQuantity', 'WeightValue:IfcMassMeasure'],
  ['IfcQuantityTime', 'IfcPhysicalSimpleQuantity', 'TimeValue:IfcTimeMeasure'],
  ['IfcMaterial', null, 'Name:IfcLabel'],
  ['IfcMaterialLayer', null, 'Material:IfcMaterial? LayerThickness:IfcPositiveLengthMeasure IsVentilated:IfcLogical?'],
  ['IfcMaterialLayerSet', null, 'MaterialLayers:L:IfcMaterialLayer LayerSetName:IfcLabel?'],
  [
    'IfcMaterialLayerSetUsage',
    null,
    'ForLayerSet:IfcMaterialLayerSet LayerSetDirection:IfcLayerSetDirectionEnum DirectionSense:IfcDirectionSenseEnum OffsetFromReferenceLine:IfcLengthMeasure',
  ],
  ['IfcMaterialList', null, 'Materials:L:IfcMaterial'],
  ['IfcExternalReference', null, 'Location:IfcLabel? ItemReference:IfcIdentifier? Name:IfcLabel?', 1],
  ['IfcClassificationReference', 'IfcExternalReference', 'ReferencedSource:IfcClassification?'],
  ['IfcClassification', null, 'Source:IfcLabel Edition:IfcLabel EditionDate:IfcCalendarDate? Name:IfcLabel'],
];

/**
 * IFC4X3: IFC4에서 IfcBuildingElement → IfcBuiltElement, 시설(IfcFacility·IfcFacilityPart)이 더해지고
 * IfcBuilding이 IfcFacility 밑으로 간다. IfcClassification.Location은 Specification이 됐다.
 * IfcFacilityPart의 속성은 IFC4.3 문서 원본(buildingSMART IFC4.3.x-development)의 순서(PredefinedType, UsageType)를 따랐다
 */
const IFC4X3: Def[] = IFC4.map((d): Def => {
  if (d[0] === 'IfcBuildingElement') return ['IfcBuiltElement', 'IfcElement', '', 1];
  if (d[0] === 'IfcBuildingElementType') return ['IfcBuiltElementType', 'IfcElementType', '', 1];
  if (d[1] === 'IfcBuildingElement') return [d[0], 'IfcBuiltElement', d[2], d[3]];
  if (d[1] === 'IfcBuildingElementType') return [d[0], 'IfcBuiltElementType', d[2], d[3]];
  if (d[0] === 'IfcBuilding') return [d[0], 'IfcFacility', d[2], d[3]];
  if (d[0] === 'IfcClassification') return [d[0], d[1], d[2].replace('Location:', 'Specification:'), d[3]];
  return d;
}).concat([
  ['IfcFacility', 'IfcSpatialStructureElement', ''],
  ['IfcBridge', 'IfcFacility', 'PredefinedType:IfcBridgeTypeEnum?'],
  ['IfcFacilityPart', 'IfcSpatialStructureElement', 'PredefinedType:IfcFacilityPartTypeSelect? UsageType:IfcFacilityUsageEnum'],
]);

const BASE = new Set<BaseType>(['STRING', 'REAL', 'INTEGER', 'NUMBER', 'BOOLEAN', 'LOGICAL', 'BINARY']);
/** 끝이 Enum이 아닌 열거형 */
const ENUMS = new Set(['IfcSIPrefix', 'IfcSIUnitName']);
/** SELECT 형(끝이 Select가 아닌 것 포함) */
const SELECTS = new Set([
  'IfcValue', 'IfcUnit', 'IfcLayeredItem', 'IfcMaterialSelect', 'IfcAxis2Placement', 'IfcDefinitionSelect',
  'IfcClassificationNotationSelect', 'IfcClassificationSelect', 'IfcClassificationReferenceSelect',
  'IfcObjectReferenceSelect', 'IfcPropertySetDefinitionSelect', 'IfcFacilityPartTypeSelect',
]);
/** 정의형 → 기본형(시험에 쓰는 것만) */
function definedBase(name: string): BaseType {
  if (/^Ifc(Label|Text|Identifier|GloballyUniqueId|URIReference|Date|DateTime)$/.test(name)) return 'STRING';
  if (name === 'IfcBoolean') return 'BOOLEAN';
  if (name === 'IfcLogical') return 'LOGICAL';
  if (/^Ifc(Integer|TimeStamp|DimensionCount|CardinalPointReference)$/.test(name)) return 'INTEGER';
  if (name === 'IfcCountMeasure') return 'NUMBER';
  return 'REAL';
}

function build(id: SchemaId, defs: Def[]): SchemaTable {
  const names = defs.map((d) => d[0].toUpperCase());
  const index = new Map(names.map((n, i) => [n, i]));
  if (index.size !== names.length) throw new Error(`시험 스키마 ${id}: 같은 엔터티가 두 번 있다`);
  const entities = new Set(defs.map((d) => d[0]));
  const defined = new Map<string, BaseType>();
  const enums = new Map<string, readonly string[]>();
  const selects = new Map<string, readonly string[]>();
  const typeOf = (spec: string): AttrType => {
    if (spec.startsWith('L:') || spec.startsWith('S:')) return { k: spec[0] === 'L' ? 'list' : 'set', of: typeOf(spec.slice(2)), min: 1, max: -1 };
    if (BASE.has(spec as BaseType)) return { k: 'base', base: spec as BaseType };
    if (entities.has(spec)) return { k: 'entity', name: spec };
    if (spec.endsWith('Enum') || ENUMS.has(spec)) {
      enums.set(spec.toUpperCase(), []);
      return { k: 'enum', name: spec };
    }
    if (SELECTS.has(spec) || spec.endsWith('Select')) {
      selects.set(spec.toUpperCase(), []);
      return { k: 'select', name: spec };
    }
    // 표에 없는 엔터티(IfcPostalAddress 등)와 정의형을 가른다: 정의형은 Measure·Label 같은 꼴
    if (/Measure$|^Ifc(Label|Text|Identifier|GloballyUniqueId|URIReference|Date|DateTime|Boolean|Logical|Integer|Real|TimeStamp|DimensionCount|CardinalPointReference)$/.test(spec)) {
      defined.set(spec.toUpperCase(), definedBase(spec));
      return { k: 'defined', name: spec };
    }
    return { k: 'entity', name: spec };
  };
  const own = defs.map((d) =>
    d[2]
      .split(/\s+/)
      .filter(Boolean)
      .map((a): AttrDef => {
        const [name, ...rest] = a.split(':');
        let spec = rest.join(':');
        const optional = spec.endsWith('?');
        if (optional) spec = spec.slice(0, -1);
        return { name: name!, type: typeOf(spec), optional };
      }),
  );
  const parent = new Int16Array(defs.length).fill(-1);
  defs.forEach((d, i) => {
    if (d[1]) {
      const p = index.get(d[1].toUpperCase());
      if (p === undefined) throw new Error(`시험 스키마 ${id}: ${d[0]}의 상위형 ${d[1]}이 없다`);
      parent[i] = p;
    }
  });
  const attrs: AttrDef[][] = defs.map((_, i) => {
    const chain: number[] = [];
    for (let t = i; t >= 0; t = parent[t]!) chain.unshift(t);
    return chain.flatMap((t) => own[t]!);
  });
  const abstract = Uint8Array.from(defs.map((d) => (d[3] ? 1 : 0)));
  // 화면용 원래 표기(contracts SchemaTable.display) — 시험 표는 정의에 적은 표기 그대로
  const display = defs.map((d) => d[0]);
  return { id, names, display, parent, abstract, attrs, defined, enums, selects };
}

export function schemaApi(table: SchemaTable): SchemaApi {
  const index = new Map(table.names.map((n, i) => [n, i]));
  const children = new Map<number, number[]>();
  table.parent.forEach((p, i) => {
    if (p >= 0) {
      let l = children.get(p);
      if (!l) children.set(p, (l = []));
      l.push(i);
    }
  });
  const subCache = new Map<number, number[]>();
  const attrCache = new Map<number, Map<string, number>>();
  return {
    table,
    code: (name) => index.get(name.toUpperCase()) ?? -1,
    isSubtype: (t, of) => {
      for (let x = t; x >= 0; x = table.parent[x]!) if (x === of) return true;
      return false;
    },
    attrIndex: (t, name) => {
      let m = attrCache.get(t);
      if (!m) {
        m = new Map((table.attrs[t] ?? []).map((a, i) => [a.name, i]));
        attrCache.set(t, m);
      }
      return m.get(name) ?? -1;
    },
    subtypes: (t) => {
      let r = subCache.get(t);
      if (!r) {
        r = [];
        const stack = [t];
        while (stack.length) {
          const x = stack.pop()!;
          r.push(x);
          stack.push(...(children.get(x) ?? []));
        }
        subCache.set(t, r);
      }
      return r;
    },
  };
}

const tables = new Map<SchemaId, SchemaTable>();
export function miniSchema(id: SchemaId): SchemaApi {
  let t = tables.get(id);
  if (!t) tables.set(id, (t = build(id, id === 'IFC2X3' ? IFC2X3 : id === 'IFC4X3' ? IFC4X3 : IFC4)));
  return schemaApi(t);
}
