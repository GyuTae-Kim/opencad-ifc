import { describe, expect, it } from 'vitest';
import { decodeValue, formatNumber, modelUnits, readUnit, toModelUnit, valueLabel, withUnit } from '../../../src/ifc/model';
import { StepEnum, StepTyped } from '../../../src/kernel/part21';
import { convertUnit, defaultUnit, typedUnit } from '../../../src/ifc/model/units';
import { bare, ifc2x3, ifc4 } from './helpers';

describe('단위', () => {
  it('IFC4 밀리미터·제곱미터·도·kg/m³(유도 단위)', () => {
    const u = modelUnits(ifc4());
    expect(u.assigned).toBe(true);
    expect(u.length.symbol).toBe('mm');
    expect(u.toMetre).toBeCloseTo(0.001, 12);
    expect(u.area.symbol).toBe('m²');
    expect(u.volume.symbol).toBe('m³');
    expect(u.angle.symbol).toBe('°');
    expect(u.angle.toSI).toBeCloseTo(Math.PI / 180, 12);
    expect(u.mass.symbol).toBe('kg');
    expect(u.mass.toSI).toBe(1);
    expect(u.time.symbol).toBe('s');
    const density = u.byType.get('MASSDENSITYUNIT')!;
    expect(density.symbol).toBe('kg/m³');
    expect(density.toSI).toBeCloseTo(1, 12);
    // 모형에 없는 종류는 SI 기본값
    expect(u.byType.get('THERMALTRANSMITTANCEUNIT')!.symbol).toBe('W/(m²·K)');
  });

  it('접두어 붙은 넓이·부피 단위는 배율이 거듭제곱', () => {
    const s = ifc4();
    const mm3 = readUnit(s, 23)!;
    expect(mm3.symbol).toBe('mm³');
    expect(mm3.toSI).toBeCloseTo(1e-9, 20);
    // 1.2e9 mm³ → 모형 부피 단위(m³) 1.2
    expect(toModelUnit(modelUnits(s), 1.2e9, mm3)).toBeCloseTo(1.2, 9);
  });

  it('IFC2X3 피트(환산 단위)', () => {
    const u = modelUnits(ifc2x3());
    expect(u.length.symbol).toBe('ft');
    expect(u.toMetre).toBeCloseTo(0.3048, 12);
    expect(u.area.symbol).toBe('ft²');
    expect(u.area.toSI).toBeCloseTo(0.09290304, 12);
    expect(u.volume.symbol).toBe('ft³');
    expect(u.angle.symbol).toBe('°');
  });

  it('단위 지정이 없으면 SI', () => {
    const u = modelUnits(bare());
    expect(u.assigned).toBe(false);
    expect(u.length.symbol).toBe('m');
    expect(u.toMetre).toBe(1);
  });

  it('형식 있는 값 해독', () => {
    const s = ifc4();
    const u = modelUnits(s);
    expect(decodeValue(s, new StepTyped('IFCLABEL', 'x'), u).value).toEqual({ k: 'text', v: 'x' });
    expect(decodeValue(s, new StepTyped('IFCBOOLEAN', new StepEnum('T')), u).value).toEqual({ k: 'bool', v: true });
    expect(decodeValue(s, new StepTyped('IFCLOGICAL', new StepEnum('U')), u).value).toEqual({ k: 'bool', v: null });
    expect(decodeValue(s, new StepTyped('IFCLENGTHMEASURE', 1.5), u).value).toEqual({ k: 'num', v: 1.5, unit: 'mm' });
    expect(decodeValue(s, new StepTyped('IFCPLANEANGLEMEASURE', 90), u).value).toEqual({ k: 'num', v: 90, unit: '°' });
    expect(decodeValue(s, new StepTyped('IFCRATIOMEASURE', 0.5), u).value).toEqual({ k: 'num', v: 0.5 });
    expect(decodeValue(s, new StepEnum('STANDARD'), u).value).toEqual({ k: 'enum', v: ['STANDARD'] });
    expect(decodeValue(s, null, u).value).toEqual({ k: 'none' });
  });

  it('넣은 단위 글 읽기(27차): 기호·이름·대소문자·제곱 글, 모르거나 뜻이 갈리면 읽지 않는다', () => {
    const si = (text: string, type = 'LENGTHUNIT') => typedUnit(text, defaultUnit(type))?.toSI;
    for (const [text, m] of [['mm', 1e-3], ['MM', 1e-3], ['㎜', 1e-3], ['cm', 1e-2], ['M', 1], ['km', 1e3], ['in', 0.0254], ['Inches', 0.0254], ['"', 0.0254], ["'", 0.3048], ['feet', 0.3048], ['yd', 0.9144]] as const)
      expect.soft(si(text), text).toBeCloseTo(m, 12);
    for (const text of ['m²', 'm2', 'm^2', '㎡', 'M2']) expect.soft(si(text, 'AREAUNIT'), text).toBe(1);
    expect(si('sq ft', 'AREAUNIT')).toBeCloseTo(0.09290304, 12);
    expect(si('mm²', 'AREAUNIT')).toBeCloseTo(1e-6, 15);
    expect(si('L', 'VOLUMEUNIT')).toBeCloseTo(1e-3, 12);
    expect(si('MPa', 'PRESSUREUNIT')).toBe(1e6);
    expect(si('t', 'MASSUNIT')).toBe(1000);
    for (const [text, type] of [['mpa', 'PRESSUREUNIT'], ['foo', 'LENGTHUNIT'], ['m²', 'LENGTHUNIT'], ['kg', 'LENGTHUNIT'], ['m', 'MONETARYUNIT']] as const) expect.soft(si(text, type), `${text} ${type}`).toBeUndefined();
    // 척도 단위와 같은 기호면 그 단위 그대로(모형이 정한 배율·유도 단위)
    const own = { type: 'THERMALTRANSMITTANCEUNIT', symbol: 'W/(m²·K)', toSI: 1, id: 7 };
    expect(typedUnit('W/(m2·K)', own)).toBe(own);
    const kelvin = defaultUnit('THERMODYNAMICTEMPERATUREUNIT');
    expect(convertUnit(294.15, kelvin, typedUnit('°C', kelvin)!)).toBeCloseTo(21, 9);
  });

  it('숫자·단위 표시', () => {
    expect(formatNumber(1499.9999999)).toBe('1500');
    expect(formatNumber(12.3456789)).toBe('12.3457');
    expect(formatNumber(0.000123)).toBe('0.000123');
    expect(formatNumber(1234567)).toBe('1234567');
    expect(withUnit(90, '°')).toBe('90°');
    expect(withUnit(200, 'mm')).toBe('200 mm');
    // 범위는 속성 칸(app format fmtValue)과 같은 「~」 꼴, 한쪽만 있으면 단위를 그 수에 붙인다(5차 — 전에는 「1 – 2 K」·「1 –  K」)
    expect(valueLabel({ k: 'range', lower: 1, upper: 2, unit: 'K' })).toBe('1 ~ 2 K');
    expect(valueLabel({ k: 'range', lower: 1, unit: 'K' })).toBe('1 K ~');
    expect(valueLabel({ k: 'range', upper: 2, unit: 'K' })).toBe('~ 2 K');
    expect(valueLabel({ k: 'range', lower: -10, upper: 30, unit: '°' })).toBe('-10 ~ 30°');
    expect(valueLabel({ k: 'range', lower: 1, upper: 2 })).toBe('1 ~ 2');
  });
});
