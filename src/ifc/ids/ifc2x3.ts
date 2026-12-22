/**
 * IFC2X3에서 요소 클래스만으로 갈라지지 않는 이름들(40차). 근거: buildingSMART IDS의 ImplementersDocumentation 「ifc2x3-occurrence-type-mapping-table」 —
 * IDS가 IFCAIRTERMINAL을 찾으면 IFC2X3에서는 형식이 IfcAirTerminalType인 IfcFlowTerminal이다. 요소 클래스 → 이름들(형식의 클래스는 이름 + TYPE)
 */
const names = (s: string): string[] => s.split(' ').map((n) => `IFC${n.toUpperCase()}`);

export const IFC2X3_NAMES: Record<string, string[]> = {
  IFCFURNISHINGELEMENT: names('Furniture SystemFurnitureElement'),
  IFCDISTRIBUTIONCONTROLELEMENT: names('Actuator Alarm Controller FlowInstrument Sensor'),
  IFCENERGYCONVERSIONDEVICE: names(
    'AirToAirHeatRecovery Boiler Chiller Coil Condenser CooledBeam CoolingTower ElectricGenerator ElectricMotor EvaporativeCooler Evaporator HeatExchanger Humidifier MotorConnection SpaceHeater Transformer TubeBundle UnitaryEquipment',
  ),
  IFCFLOWCONTROLLER: names('AirTerminalBox Damper ElectricTimeControl FlowMeter ProtectiveDevice SwitchingDevice Valve'),
  IFCFLOWFITTING: names('CableCarrierFitting DuctFitting JunctionBox PipeFitting'),
  IFCFLOWMOVINGDEVICE: names('Compressor Fan Pump'),
  IFCFLOWSEGMENT: names('CableCarrierSegment CableSegment DuctSegment PipeSegment'),
  IFCFLOWSTORAGEDEVICE: names('ElectricFlowStorageDevice Tank'),
  IFCFLOWTERMINAL: names('AirTerminal ElectricAppliance FireSuppressionTerminal Lamp LightFixture Outlet SanitaryTerminal StackTerminal WasteTerminal'),
  IFCFLOWTREATMENTDEVICE: names('DuctSilencer Filter'),
  IFCEQUIPMENTELEMENT: names('VibrationIsolator'),
};
