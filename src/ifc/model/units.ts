/**
 * 단위: IfcProject.UnitsInContext(IfcUnitAssignment)를 읽어 단위 종류(LENGTHUNIT 등)마다 기호와 SI 환산 배율을 정한다.
 * IfcSIUnit(접두어 MILLI 등), IfcConversionBasedUnit(foot·inch·degree), IfcDerivedUnit(kg/m³ 등), IfcMonetaryUnit(EUR),
 * IfcContextDependentUnit(roll처럼 다른 단위로 바꿀 수 없는 것)을 다룬다.
 * 모형에 없는 종류는 SI 기본 단위로 본다(IFC 규정은 아니지만 대부분의 작성 프로그램이 그렇게 낸다).
 */
import type { EntityStore, ExpressId } from '../../contracts';
import { StepEnum, type StepValue } from '../../kernel/part21';
import { cacheOf } from './context';
import { attr, idsOf, isA, numOf, ref, refs, str } from './util';

export interface UnitInfo {
  /** IfcUnitEnum / IfcDerivedUnitEnum 값(LENGTHUNIT·MASSDENSITYUNIT…). 통화와 상황 단위는 「종류:이름」(MONETARYUNIT:EUR) — type이 같은 단위끼리만 바꿀 수 있다 */
  type: string;
  /** 화면 기호(mm·m²·ft·°) */
  symbol: string;
  /** SI 값 = 값 × toSI + offset(섭씨·화씨만 offset이 있다) */
  toSI: number;
  offset?: number;
  /** 단위 엔터티(기본값이면 0) */
  id: ExpressId;
}

export interface ModelUnits {
  /** 단위 종류 → 단위(모형에 지정된 것 + SI 기본값) */
  byType: ReadonlyMap<string, UnitInfo>;
  length: UnitInfo;
  area: UnitInfo;
  volume: UnitInfo;
  angle: UnitInfo;
  mass: UnitInfo;
  time: UnitInfo;
  /** 길이 단위 → 미터 배율 */
  toMetre: number;
  /** 모형에 IfcUnitAssignment가 있었는지 */
  assigned: boolean;
}

const PREFIX: Record<string, [number, string]> = {
  EXA: [1e18, 'E'], PETA: [1e15, 'P'], TERA: [1e12, 'T'], GIGA: [1e9, 'G'], MEGA: [1e6, 'M'], KILO: [1e3, 'k'],
  HECTO: [1e2, 'h'], DECA: [1e1, 'da'], DECI: [1e-1, 'd'], CENTI: [1e-2, 'c'], MILLI: [1e-3, 'm'], MICRO: [1e-6, 'µ'],
  NANO: [1e-9, 'n'], PICO: [1e-12, 'p'], FEMTO: [1e-15, 'f'], ATTO: [1e-18, 'a'],
};

/** IfcSIUnitName → [기호, 접두어 거듭제곱(넓이 2·부피 3), 접두어 없을 때 SI 배율] */
const SI_NAME: Record<string, [string, number, number]> = {
  METRE: ['m', 1, 1], SQUARE_METRE: ['m²', 2, 1], CUBIC_METRE: ['m³', 3, 1],
  // SI 질량 기본 단위는 kg — GRAM 자체는 0.001
  GRAM: ['g', 1, 1e-3], SECOND: ['s', 1, 1], RADIAN: ['rad', 1, 1], STERADIAN: ['sr', 1, 1],
  KELVIN: ['K', 1, 1], DEGREE_CELSIUS: ['°C', 1, 1], AMPERE: ['A', 1, 1], MOLE: ['mol', 1, 1], CANDELA: ['cd', 1, 1],
  NEWTON: ['N', 1, 1], PASCAL: ['Pa', 1, 1], JOULE: ['J', 1, 1], WATT: ['W', 1, 1], HERTZ: ['Hz', 1, 1],
  VOLT: ['V', 1, 1], OHM: ['Ω', 1, 1], COULOMB: ['C', 1, 1], FARAD: ['F', 1, 1], SIEMENS: ['S', 1, 1],
  WEBER: ['Wb', 1, 1], TESLA: ['T', 1, 1], HENRY: ['H', 1, 1], LUMEN: ['lm', 1, 1], LUX: ['lx', 1, 1],
  BECQUEREL: ['Bq', 1, 1], GRAY: ['Gy', 1, 1], SIEVERT: ['Sv', 1, 1],
};

/** 환산 단위 이름(소문자) → [기호, 환산 배율이 깨졌을 때 쓸 SI 배율] */
const CONVERSION: Record<string, [string, number]> = {
  foot: ['ft', 0.3048], feet: ['ft', 0.3048], ft: ['ft', 0.3048], 'us survey foot': ['ft', 1200 / 3937],
  inch: ['in', 0.0254], inches: ['in', 0.0254], yard: ['yd', 0.9144], mile: ['mi', 1609.344],
  'square foot': ['ft²', 0.09290304], 'square feet': ['ft²', 0.09290304], 'sq ft': ['ft²', 0.09290304],
  'square inch': ['in²', 0.00064516], 'square yard': ['yd²', 0.83612736], acre: ['ac', 4046.8564224],
  'square mile': ['mi²', 2589988.110336],
  'cubic foot': ['ft³', 0.028316846592], 'cubic feet': ['ft³', 0.028316846592], 'cubic inch': ['in³', 0.000016387064],
  'cubic yard': ['yd³', 0.764554857984], gallon: ['gal', 0.003785411784], 'us gallon': ['gal', 0.003785411784],
  'imperial gallon': ['gal', 0.00454609], litre: ['L', 0.001], liter: ['L', 0.001],
  degree: ['°', Math.PI / 180], deg: ['°', Math.PI / 180], grad: ['gon', Math.PI / 200], gon: ['gon', Math.PI / 200],
  minute: ['min', 60], hour: ['h', 3600], day: ['d', 86400], week: ['wk', 604800], year: ['yr', 31557600],
  pound: ['lb', 0.45359237], ounce: ['oz', 0.028349523125], ton: ['t', 1000], tonne: ['t', 1000],
  'short ton': ['ton', 907.18474], kip: ['kip', 4448.2216152605], 'pound-force': ['lbf', 4.4482216152605],
  psi: ['psi', 6894.757293168],
};

/** 측정 형(IFCLENGTHMEASURE…) → 단위 종류 */
const MEASURE_UNIT: Record<string, string> = {
  IFCLENGTHMEASURE: 'LENGTHUNIT', IFCPOSITIVELENGTHMEASURE: 'LENGTHUNIT', IFCNONNEGATIVELENGTHMEASURE: 'LENGTHUNIT',
  IFCAREAMEASURE: 'AREAUNIT', IFCVOLUMEMEASURE: 'VOLUMEUNIT',
  IFCPLANEANGLEMEASURE: 'PLANEANGLEUNIT', IFCPOSITIVEPLANEANGLEMEASURE: 'PLANEANGLEUNIT',
  IFCMASSMEASURE: 'MASSUNIT', IFCTIMEMEASURE: 'TIMEUNIT',
  IFCTHERMODYNAMICTEMPERATUREMEASURE: 'THERMODYNAMICTEMPERATUREUNIT',
  IFCELECTRICCURRENTMEASURE: 'ELECTRICCURRENTUNIT', IFCELECTRICVOLTAGEMEASURE: 'ELECTRICVOLTAGEUNIT',
  IFCELECTRICRESISTANCEMEASURE: 'ELECTRICRESISTANCEUNIT', IFCELECTRICCAPACITANCEMEASURE: 'ELECTRICCAPACITANCEUNIT',
  IFCELECTRICCHARGEMEASURE: 'ELECTRICCHARGEUNIT', IFCPOWERMEASURE: 'POWERUNIT', IFCFORCEMEASURE: 'FORCEUNIT',
  IFCPRESSUREMEASURE: 'PRESSUREUNIT', IFCENERGYMEASURE: 'ENERGYUNIT', IFCFREQUENCYMEASURE: 'FREQUENCYUNIT',
  IFCILLUMINANCEMEASURE: 'ILLUMINANCEUNIT', IFCLUMINOUSFLUXMEASURE: 'LUMINOUSFLUXUNIT',
  IFCLUMINOUSINTENSITYMEASURE: 'LUMINOUSINTENSITYUNIT', IFCSOLIDANGLEMEASURE: 'SOLIDANGLEUNIT',
  IFCAMOUNTOFSUBSTANCEMEASURE: 'AMOUNTOFSUBSTANCEUNIT',
  IFCTHERMALTRANSMITTANCEMEASURE: 'THERMALTRANSMITTANCEUNIT', IFCMASSDENSITYMEASURE: 'MASSDENSITYUNIT',
  IFCLINEARVELOCITYMEASURE: 'LINEARVELOCITYUNIT', IFCVOLUMETRICFLOWRATEMEASURE: 'VOLUMETRICFLOWRATEUNIT',
  IFCTHERMALCONDUCTIVITYMEASURE: 'THERMALCONDUCTANCEUNIT', IFCTHERMALRESISTANCEMEASURE: 'THERMALRESISTANCEUNIT',
  IFCMASSFLOWRATEMEASURE: 'MASSFLOWRATEUNIT', IFCHEATFLUXDENSITYMEASURE: 'HEATFLUXDENSITYUNIT',
  IFCLINEARFORCEMEASURE: 'LINEARFORCEUNIT', IFCMASSPERLENGTHMEASURE: 'MASSPERLENGTHUNIT',
  IFCMOMENTOFINERTIAMEASURE: 'MOMENTOFINERTIAUNIT', IFCTORQUEMEASURE: 'TORQUEUNIT',
  IFCAREADENSITYMEASURE: 'AREADENSITYUNIT', IFCSPECIFICHEATCAPACITYMEASURE: 'SPECIFICHEATCAPACITYUNIT',
  IFCSOUNDPOWERMEASURE: 'SOUNDPOWERUNIT', IFCSOUNDPRESSUREMEASURE: 'SOUNDPRESSUREUNIT',
  // 30차: 여기 없던 측정 형은 모형이 단위를 정했어도 속성 칸·일람표에 단위 없이 보였다
  IFCMONETARYMEASURE: 'MONETARYUNIT',
  IFCMODULUSOFELASTICITYMEASURE: 'MODULUSOFELASTICITYUNIT', IFCSHEARMODULUSMEASURE: 'SHEARMODULUSUNIT', IFCPLANARFORCEMEASURE: 'PLANARFORCEUNIT',
  IFCLINEARMOMENTMEASURE: 'LINEARMOMENTUNIT', IFCLINEARSTIFFNESSMEASURE: 'LINEARSTIFFNESSUNIT', IFCROTATIONALSTIFFNESSMEASURE: 'ROTATIONALSTIFFNESSUNIT',
  IFCMODULUSOFSUBGRADEREACTIONMEASURE: 'MODULUSOFSUBGRADEREACTIONUNIT', IFCMODULUSOFLINEARSUBGRADEREACTIONMEASURE: 'MODULUSOFLINEARSUBGRADEREACTIONUNIT',
  IFCMODULUSOFROTATIONALSUBGRADEREACTIONMEASURE: 'MODULUSOFROTATIONALSUBGRADEREACTIONUNIT',
  IFCSECTIONMODULUSMEASURE: 'SECTIONMODULUSUNIT', IFCSECTIONALAREAINTEGRALMEASURE: 'SECTIONAREAINTEGRALUNIT', IFCROTATIONALMASSMEASURE: 'ROTATIONALMASSUNIT',
  IFCWARPINGCONSTANTMEASURE: 'WARPINGCONSTANTUNIT', IFCWARPINGMOMENTMEASURE: 'WARPINGMOMENTUNIT',
  IFCACCELERATIONMEASURE: 'ACCELERATIONUNIT', IFCANGULARVELOCITYMEASURE: 'ANGULARVELOCITYUNIT', IFCROTATIONALFREQUENCYMEASURE: 'ROTATIONALFREQUENCYUNIT',
  IFCCURVATUREMEASURE: 'CURVATUREUNIT', IFCINTEGERCOUNTRATEMEASURE: 'INTEGERCOUNTRATEUNIT',
  IFCDYNAMICVISCOSITYMEASURE: 'DYNAMICVISCOSITYUNIT', IFCKINEMATICVISCOSITYMEASURE: 'KINEMATICVISCOSITYUNIT',
  IFCTEMPERATUREGRADIENTMEASURE: 'TEMPERATUREGRADIENTUNIT', IFCTEMPERATURERATEOFCHANGEMEASURE: 'TEMPERATURERATEOFCHANGEUNIT',
  IFCTHERMALADMITTANCEMEASURE: 'THERMALADMITTANCEUNIT', IFCTHERMALEXPANSIONCOEFFICIENTMEASURE: 'THERMALEXPANSIONCOEFFICIENTUNIT',
  IFCHEATINGVALUEMEASURE: 'HEATINGVALUEUNIT', IFCVAPORPERMEABILITYMEASURE: 'VAPORPERMEABILITYUNIT', IFCMOISTUREDIFFUSIVITYMEASURE: 'MOISTUREDIFFUSIVITYUNIT',
  IFCISOTHERMALMOISTURECAPACITYMEASURE: 'ISOTHERMALMOISTURECAPACITYUNIT', IFCMOLECULARWEIGHTMEASURE: 'MOLECULARWEIGHTUNIT',
  IFCIONCONCENTRATIONMEASURE: 'IONCONCENTRATIONUNIT', IFCPHMEASURE: 'PHUNIT',
  IFCSOUNDPOWERLEVELMEASURE: 'SOUNDPOWERLEVELUNIT', IFCSOUNDPRESSURELEVELMEASURE: 'SOUNDPRESSURELEVELUNIT',
  IFCLUMINOUSINTENSITYDISTRIBUTIONMEASURE: 'LUMINOUSINTENSITYDISTRIBUTIONUNIT', IFCINDUCTANCEMEASURE: 'INDUCTANCEUNIT',
  IFCMAGNETICFLUXMEASURE: 'MAGNETICFLUXUNIT', IFCMAGNETICFLUXDENSITYMEASURE: 'MAGNETICFLUXDENSITYUNIT', IFCELECTRICCONDUCTANCEMEASURE: 'ELECTRICCONDUCTANCEUNIT',
  IFCRADIOACTIVITYMEASURE: 'RADIOACTIVITYUNIT', IFCABSORBEDDOSEMEASURE: 'ABSORBEDDOSEUNIT', IFCDOSEEQUIVALENTMEASURE: 'DOSEEQUIVALENTUNIT',
};

/** 수량 엔터티 → 단위 종류(Count·Number는 단위 없음) */
export const QUANTITY_UNIT: Record<string, string | undefined> = {
  IFCQUANTITYLENGTH: 'LENGTHUNIT', IFCQUANTITYAREA: 'AREAUNIT', IFCQUANTITYVOLUME: 'VOLUMEUNIT',
  IFCQUANTITYWEIGHT: 'MASSUNIT', IFCQUANTITYTIME: 'TIMEUNIT', IFCQUANTITYCOUNT: undefined, IFCQUANTITYNUMBER: undefined,
};

/** 모형에 지정이 없을 때 쓰는 SI 기본 단위 기호. IFC4 명세의 측정 형 설명(「Usually measured in …」)이 배수 붙은 단위(MJ/kg·kN·m²)를 적거나 정하지 않은 형은 넘겨짚지 않는다 */
const SI_DEFAULT: Record<string, string> = {
  LENGTHUNIT: 'm', AREAUNIT: 'm²', VOLUMEUNIT: 'm³', PLANEANGLEUNIT: 'rad', MASSUNIT: 'kg', TIMEUNIT: 's',
  THERMODYNAMICTEMPERATUREUNIT: 'K', ELECTRICCURRENTUNIT: 'A', ELECTRICVOLTAGEUNIT: 'V', ELECTRICRESISTANCEUNIT: 'Ω',
  ELECTRICCAPACITANCEUNIT: 'F', ELECTRICCHARGEUNIT: 'C', POWERUNIT: 'W', FORCEUNIT: 'N', PRESSUREUNIT: 'Pa',
  ENERGYUNIT: 'J', FREQUENCYUNIT: 'Hz', ILLUMINANCEUNIT: 'lx', LUMINOUSFLUXUNIT: 'lm', LUMINOUSINTENSITYUNIT: 'cd',
  SOLIDANGLEUNIT: 'sr', AMOUNTOFSUBSTANCEUNIT: 'mol', THERMALTRANSMITTANCEUNIT: 'W/(m²·K)', MASSDENSITYUNIT: 'kg/m³',
  LINEARVELOCITYUNIT: 'm/s', VOLUMETRICFLOWRATEUNIT: 'm³/s', THERMALCONDUCTANCEUNIT: 'W/(m·K)',
  THERMALRESISTANCEUNIT: 'm²·K/W', MASSFLOWRATEUNIT: 'kg/s', HEATFLUXDENSITYUNIT: 'W/m²', LINEARFORCEUNIT: 'N/m',
  MASSPERLENGTHUNIT: 'kg/m', MOMENTOFINERTIAUNIT: 'm⁴', TORQUEUNIT: 'N·m', AREADENSITYUNIT: 'kg/m²',
  SPECIFICHEATCAPACITYUNIT: 'J/(kg·K)', SOUNDPOWERUNIT: 'W', SOUNDPRESSUREUNIT: 'Pa',
  MODULUSOFELASTICITYUNIT: 'N/m²', SHEARMODULUSUNIT: 'N/m²', PLANARFORCEUNIT: 'N/m²', LINEARMOMENTUNIT: 'N·m/m', LINEARSTIFFNESSUNIT: 'N/m',
  ROTATIONALSTIFFNESSUNIT: 'N·m/rad', MODULUSOFSUBGRADEREACTIONUNIT: 'N/m³', MODULUSOFLINEARSUBGRADEREACTIONUNIT: 'N/m²',
  SECTIONMODULUSUNIT: 'm³', SECTIONAREAINTEGRALUNIT: 'm⁵', ROTATIONALMASSUNIT: 'kg·m²', WARPINGCONSTANTUNIT: 'm⁶',
  ACCELERATIONUNIT: 'm/s²', ROTATIONALFREQUENCYUNIT: '1/s', CURVATUREUNIT: 'rad/m', DYNAMICVISCOSITYUNIT: 'Pa·s', KINEMATICVISCOSITYUNIT: 'm²/s',
  TEMPERATUREGRADIENTUNIT: 'K/m', TEMPERATURERATEOFCHANGEUNIT: 'K/s', THERMALADMITTANCEUNIT: 'W/(m²·K)', THERMALEXPANSIONCOEFFICIENTUNIT: '1/K',
  VAPORPERMEABILITYUNIT: 'kg/(s·m·Pa)', MOISTUREDIFFUSIVITYUNIT: 'm³/s', ISOTHERMALMOISTURECAPACITYUNIT: 'm³/kg', MOLECULARWEIGHTUNIT: 'g/mol',
  SOUNDPOWERLEVELUNIT: 'dB', SOUNDPRESSURELEVELUNIT: 'dB', INDUCTANCEUNIT: 'H', MAGNETICFLUXUNIT: 'Wb', MAGNETICFLUXDENSITYUNIT: 'T',
  ELECTRICCONDUCTANCEUNIT: 'S', RADIOACTIVITYUNIT: 'Bq', ABSORBEDDOSEUNIT: 'Gy', DOSEEQUIVALENTUNIT: 'Sv',
};

/** 측정 형 이름(대소문자 무관) → 단위 종류. 단위가 없는 형(IfcLabel·IfcRatioMeasure…)은 undefined */
export function measureUnitType(measure: string): string | undefined {
  return MEASURE_UNIT[measure.toUpperCase()];
}

const MOLAR = 'MOLECULARWEIGHTUNIT';

/** 분자량만 SI의 배수다: 명세의 형 설명이 「Usually measured in g/mole」이라 단위가 없는 18은 0.018 kg/mol이다(41차 — 전에는 기호는 g/mol로 보이면서 셈은 18 kg/mol로 했다) */
export function defaultUnit(type: string): UnitInfo {
  return { type, symbol: SI_DEFAULT[type] ?? '', toSI: type === MOLAR ? 1e-3 : 1, id: 0 };
}

/** SI로 바꾼 값의 단위 기호 */
export const siSymbol = (type: string): string => (type === MOLAR ? 'kg/mol' : (SI_DEFAULT[type] ?? ''));

/** 글로 넣을 수 있는 단위의 기호(배율은 SI_NAME·CONVERSION에서) — 그 밖의 종류는 모형·속성에 적힌 기호만 읽는다 */
const TYPED_UNITS: Record<string, string> = {
  LENGTHUNIT: 'm ft in yd mi', AREAUNIT: 'm² ft² in² yd² ac mi²', VOLUMEUNIT: 'm³ L ft³ in³ yd³ gal', PLANEANGLEUNIT: 'rad ° gon',
  MASSUNIT: 'g t lb oz ton', TIMEUNIT: 's min h d wk yr', THERMODYNAMICTEMPERATUREUNIT: 'K °C', PRESSUREUNIT: 'Pa psi', FORCEUNIT: 'N lbf kip',
  POWERUNIT: 'W', ENERGYUNIT: 'J', FREQUENCYUNIT: 'Hz', ELECTRICCURRENTUNIT: 'A', ELECTRICVOLTAGEUNIT: 'V',
};

/** 단위 글 견주기: 「m²」 = 「m2」 = 「m^2」 = 「㎡」, 빈칸은 걷는다 */
const unitKey = (s: string): string => s.normalize('NFKC').replace(/[\s^]/g, '');

/** 종류마다 넣을 수 있는 단위 글과 그 단위(처음 물을 때 만든다) */
const typedTables = new Map<string, [string, UnitInfo][]>();
function typedTable(type: string): [string, UnitInfo][] {
  let list = typedTables.get(type);
  if (list) return list;
  typedTables.set(type, (list = []));
  const known = (TYPED_UNITS[type] ?? '').split(' ');
  const put = (name: string, symbol: string, toSI: number): void => void list!.push([unitKey(name), { type, symbol, toSI, id: 0 }]);
  for (const [sym, pow, scale] of Object.values(SI_NAME)) {
    if (!known.includes(sym)) continue;
    put(sym, sym, scale);
    if (sym === '°C') list[list.length - 1]![1].offset = 273.15;
    // 길이·넓이·부피에 메가 이상은 쓰지 않는다 — 「MM」이 Mm인지 mm인지 갈리지 않게
    else for (const [f, prefix] of Object.values(PREFIX)) if (f <= 1e3 || !sym.startsWith('m')) put(prefix + sym, prefix + sym, f ** pow * scale);
  }
  for (const [name, [sym, toSI]] of Object.entries(CONVERSION)) {
    if (!known.includes(sym)) continue;
    put(name, sym, toSI);
    put(sym, sym, toSI);
  }
  if (type === 'LENGTHUNIT') for (const q of ['"', '”', '″']) put(q, 'in', 0.0254);
  if (type === 'LENGTHUNIT') for (const q of ["'", '’', '′']) put(q, 'ft', 0.3048);
  return list;
}

/**
 * 사람이 넣은 단위 글(검색 「보다 큼 1 m」의 「m」) → 그 단위. to는 견줄 값의 척도 단위(종류를 정한다)이고 그 기호와 같으면 to 그대로.
 * 대소문자는 뜻이 하나일 때만 가리지 않는다(「MM」 → mm, 「mpa」는 MPa인지 mPa인지 몰라 읽지 않음). 모르는 단위면 undefined
 */
export function typedUnit(text: string, to: UnitInfo): UnitInfo | undefined {
  const want = unitKey(text);
  if (want === unitKey(to.symbol)) return to;
  const table = typedTable(to.type);
  const exact = table.find(([k]) => k === want);
  if (exact) return exact[1];
  const loose = table.filter(([k]) => k.toLowerCase() === want.toLowerCase());
  return loose.length && loose.every(([, u]) => u.toSI === loose[0]![1].toSI) ? loose[0]![1] : undefined;
}

const SUPER = ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'];
function superscript(n: number): string {
  const s = String(Math.abs(n))
    .split('')
    .map((d) => SUPER[Number(d)]!)
    .join('');
  return n < 0 ? '⁻' + s : s;
}

/** 단위 기호의 a제곱. 넓이·부피 단위는 이미 지수가 있어 곱한다(cm²의 제곱 = cm⁴ — 36차 전에는 「cm²²」) */
function raised(symbol: string, a: number): string {
  if (a === 1) return symbol;
  const own = SUPER.indexOf(symbol.slice(-1));
  return own > 0 ? symbol.slice(0, -1) + superscript(own * a) : symbol + superscript(a);
}

/** 단위 엔터티 하나를 읽는다(IfcSIUnit·IfcConversionBasedUnit·IfcDerivedUnit·IfcMonetaryUnit·IfcContextDependentUnit). 모르면 undefined */
export function readUnit(store: EntityStore, id: ExpressId, depth = 0): UnitInfo | undefined {
  if (!store.has(id) || depth > 8) return undefined;
  const type = enumName(attr(store, id, 'UnitType'));
  if (isA(store, id, 'IfcSIUnit')) {
    const name = enumName(attr(store, id, 'Name'));
    const prefix = enumName(attr(store, id, 'Prefix'));
    const base = SI_NAME[name];
    if (!base) return { type, symbol: name.toLowerCase(), toSI: 1, id };
    const [sym, pow, scale] = base;
    const p = PREFIX[prefix];
    const f = p ? p[0] ** pow : 1;
    // 접두어 KILO + GRAM → kg(SI 기본), DEGREE_CELSIUS는 켈빈과 간격이 같고 0점만 다르다
    const u: UnitInfo = { type, symbol: (p ? p[1] : '') + sym, toSI: f * scale, id };
    if (name === 'DEGREE_CELSIUS') u.offset = 273.15;
    return u;
  }
  if (isA(store, id, 'IfcConversionBasedUnit')) {
    const name = str(attr(store, id, 'Name'));
    const key = name.trim().toLowerCase().replace(/_/g, ' ');
    const known = CONVERSION[key];
    let toSI = NaN;
    const mwu = ref(attr(store, id, 'ConversionFactor'));
    if (mwu) {
      const value = numOf(attr(store, mwu, 'ValueComponent'));
      const inner = readUnit(store, ref(attr(store, mwu, 'UnitComponent')), depth + 1);
      if (Number.isFinite(value) && inner) toSI = value * inner.toSI;
    }
    // 환산 배율이 없거나 0인 깨진 파일은 이름으로 아는 배율을 쓴다
    if (!(toSI > 0) && known) toSI = known[1];
    const u: UnitInfo = { type, symbol: known ? known[0] : name, toSI: toSI > 0 ? toSI : 1, id };
    if (isA(store, id, 'IfcConversionBasedUnitWithOffset')) {
      const off = numOf(attr(store, id, 'ConversionOffset'));
      if (Number.isFinite(off)) u.offset = off * u.toSI;
    }
    if (key === 'fahrenheit' || key === 'degree fahrenheit') {
      u.symbol = '°F';
      u.toSI = 5 / 9;
      u.offset ??= 255.37222222222223;
    }
    return u;
  }
  if (isA(store, id, 'IfcDerivedUnit')) {
    const dtype = enumName(attr(store, id, 'UnitType'));
    const userType = str(attr(store, id, 'UserDefinedType'));
    let toSI = 1;
    const num: string[] = [];
    const den: string[] = [];
    for (const el of refs(attr(store, id, 'Elements'))) {
      const u = readUnit(store, ref(attr(store, el, 'Unit')), depth + 1);
      const e = numOf(attr(store, el, 'Exponent'));
      if (!u || !Number.isFinite(e) || e === 0) continue;
      toSI *= u.toSI ** e;
      (e > 0 ? num : den).push(raised(u.symbol, Math.abs(e)));
    }
    let symbol = num.join('·') || '1';
    if (den.length) symbol += '/' + (den.length > 1 ? `(${den.join('·')})` : den[0]);
    if (!num.length && !den.length) symbol = SI_DEFAULT[dtype] ?? userType;
    return { type: dtype === 'USERDEFINED' && userType ? userType : dtype, symbol, toSI, id };
  }
  if (isA(store, id, 'IfcMonetaryUnit')) {
    // IFC2X3은 Currency가 열거(.EUR.), IFC4는 문자열
    const c = attr(store, id, 'Currency');
    const symbol = c instanceof StepEnum ? c.value : str(c);
    // 통화끼리는 배율이 없다(30차 — 전에는 종류가 모두 MONETARYUNIT이라 900 USD가 유로 모형의 일람표에 900 EUR로 적혔다)
    return { type: `${MONEY}:${symbol}`, symbol, toSI: 1, id };
  }
  if (isA(store, id, 'IfcContextDependentUnit')) {
    // SI로 바꿀 수 없는 단위(30차 — 전에는 읽지 않아 「12 course」가 모형 길이 단위 「12 ft」로 보였다)
    const symbol = str(attr(store, id, 'Name'));
    return { type: `${type}:${symbol}`, symbol, toSI: 1, id };
  }
  return undefined;
}

const MONEY = 'MONETARYUNIT';

function enumName(v: StepValue | undefined): string {
  return v instanceof StepEnum ? v.value : '';
}

/** 모형 단위(저장소마다 한 번 읽어 캐시) */
export function modelUnits(store: EntityStore): ModelUnits {
  const c = cacheOf(store);
  return (c.units ??= readUnits(store));
}

/** IfcProject.UnitsInContext → 없으면 파일의 첫 IfcUnitAssignment */
export function readUnits(store: EntityStore): ModelUnits {
  let assignment = 0;
  for (const p of idsOf(store, 'IfcProject')) {
    assignment = ref(attr(store, p, 'UnitsInContext'));
    if (assignment) break;
  }
  if (!assignment) assignment = idsOf(store, 'IfcUnitAssignment')[0] ?? 0;
  const byType = new Map<string, UnitInfo>();
  if (assignment) {
    for (const u of refs(attr(store, assignment, 'Units'))) {
      const info = readUnit(store, u);
      // 같은 종류가 둘이면 처음 것(규정 위반 파일)
      const kind = info?.type.startsWith(`${MONEY}:`) ? MONEY : info?.type;
      if (info && kind && !byType.has(kind)) byType.set(kind, info);
    }
  }
  for (const t of Object.keys(SI_DEFAULT)) if (!byType.has(t)) byType.set(t, defaultUnit(t));
  const g = (t: string) => byType.get(t)!;
  return {
    byType,
    length: g('LENGTHUNIT'),
    area: g('AREAUNIT'),
    volume: g('VOLUMEUNIT'),
    angle: g('PLANEANGLEUNIT'),
    mass: g('MASSUNIT'),
    time: g('TIMEUNIT'),
    toMetre: g('LENGTHUNIT').toSI,
    assigned: assignment !== 0,
  };
}

/** 측정 형에 맞는 모형 단위(없으면 undefined: 단위 없는 형) */
export function unitForMeasure(units: ModelUnits, measure: string): UnitInfo | undefined {
  const t = measureUnitType(measure);
  return t ? units.byType.get(t) : undefined;
}

/**
 * 숫자를 맞출 단위(검색 비교·색칠 범례·일람표의 척도). 모형(IfcUnitAssignment)이 그 종류 단위를 정했으면 모형 단위,
 * 정하지 않았으면 속성에 따로 붙은 단위(from) 그대로, 둘 다 없으면 SI 기본 단위.
 * IFC 규정상 붙은 단위가 전역 단위를 덮고, 전역 단위는 IfcProject.UnitsInContext가 정한 것뿐이다 — 모형에 온도 단위가 없는데
 * 21 °C를 우리가 정한 SI 기본(켈빈)으로 바꾸면 속성 칸은 「21 °C」, 일람표는 「294.15 (K)」로 서로 달라 보였다
 */
export function scaleUnit(units: ModelUnits, from: UnitInfo | undefined, type?: string): UnitInfo | undefined {
  const t = from?.type || type;
  const model = t ? units.byType.get(t) : undefined;
  return from?.id && !model?.id ? from : (model ?? from);
}

/** 값을 from 단위에서 to 단위로(SI를 거쳐 — 섭씨·화씨는 0점도 옮긴다) */
export function convertUnit(v: number, from: UnitInfo, to: UnitInfo): number {
  if (from.toSI === to.toSI && (from.offset ?? 0) === (to.offset ?? 0)) return v;
  const si = v * from.toSI + (from.offset ?? 0);
  return (si - (to.offset ?? 0)) / to.toSI;
}

/**
 * 값을 척도 단위(scaleUnit)로 맞춘다: 속성에 따로 단위(IfcPropertySingleValue.Unit 등)가 붙어 있고 모형이 그 종류 단위를 정했으면 모형 단위로 바꾼다.
 * 일람표 합계·검색 비교가 같은 척도에서 이뤄지게 하려는 것
 */
export function toModelUnit(units: ModelUnits, v: number, from: UnitInfo | undefined): number {
  if (!from || !from.id) return v;
  const to = scaleUnit(units, from)!;
  return to.id === from.id ? v : convertUnit(v, from, to);
}
