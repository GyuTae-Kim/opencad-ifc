import { describe, expect, it } from 'vitest';
import { EditError, encodeStepString, formatReal, formatValue } from '../../../src/ifc/write';
import { parseRaw } from '../../../src/ifc/write/raw';
import { decodeStepString, StepFile, StepTyped } from '../../../src/kernel/part21';
import { miniSchema } from './minischema';

const ascii = (s: string) => {
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
};
const decode = (enc: string) => {
  const b = ascii(enc);
  return decodeStepString(b, 0, b.length);
};

describe('encodeStepString', () => {
  it('ASCII, 따옴표, 역슬래시', () => {
    expect(encodeStepString('Wall-01')).toBe('Wall-01');
    expect(encodeStepString("it's")).toBe("it''s");
    expect(encodeStepString('a\\b')).toBe('a\\\\b');
  });

  it('BMP 글자 묶음은 \\X2\\ 하나로', () => {
    expect(encodeStepString('建筑')).toBe('\\X2\\5EFA7B51\\X0\\');
    expect(encodeStepString('외벽 마감')).toBe('\\X2\\C678BCBD\\X0\\ \\X2\\B9C8AC10\\X0\\');
    expect(encodeStepString('Größe')).toBe('Gr\\X2\\00F600DF\\X0\\e');
  });

  it('보조 평면 글자는 \\X4\\', () => {
    expect(encodeStepString('😀')).toBe('\\X4\\0001F600\\X0\\');
    // BMP 묶음과 보조 묶음이 바뀌면 닫고 다시 연다
    expect(encodeStepString('建😀')).toBe('\\X2\\5EFA\\X0\\\\X4\\0001F600\\X0\\');
  });

  it('제어 문자는 \\X\\hh', () => {
    expect(encodeStepString('a\nb\tc\u007f')).toBe('a\\X\\0Ab\\X\\09c\\X\\7F');
  });

  it('kernel decodeStepString으로 그대로 돌아온다', () => {
    const samples = [
      '',
      'plain text',
      "it's ''quoted''",
      'back\\slash \\X2\\ literal',
      '建筑 设计 中国',
      '외벽 마감 — 2층',
      'Größe ÿé',
      '😀👍🏽 emoji',
      "mix 建筑😀x\\'y",
      '\u0001\u001f\u007f',
      'tab\tnew\nline\r',
      '\ud800x lone',
      '日本語テキスト・カタカナ',
    ];
    for (const s of samples) {
      const enc = encodeStepString(s);
      expect(/^[\x20-\x7e]*$/.test(enc)).toBe(true);
      expect(decode(enc)).toBe(s);
      // 파일 안 문자열로도
      const f = new StepFile(ascii(`ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\n#1=IFCLABEL('${enc}');\nENDSEC;\nEND-ISO-10303-21;\n`));
      expect(f.get(1)!.args[0]).toBe(s);
    }
  });
});

describe('formatReal', () => {
  it('늘 소수점, 지수는 E', () => {
    expect(formatReal(3)).toBe('3.');
    expect(formatReal(-3)).toBe('-3.');
    expect(formatReal(0)).toBe('0.');
    expect(formatReal(-0)).toBe('0.');
    expect(formatReal(1.5)).toBe('1.5');
    expect(formatReal(0.1)).toBe('0.1');
    expect(formatReal(1e-7)).toBe('1.E-7');
    expect(formatReal(-2.5e-12)).toBe('-2.5E-12');
    expect(formatReal(1.5e21)).toBe('1.5E21');
    expect(formatReal(1e21)).toBe('1.E21');
    expect(formatReal(123456.789)).toBe('123456.789');
  });

  it('Part 21 REAL 문법이고 같은 수로 돌아온다', () => {
    const re = /^-?\d+\.\d*(E-?\d+)?$/;
    const xs = [Math.PI, -Math.E, 1 / 3, 2 ** 53, 2 ** -60, 5e-324, 1.7976931348623157e308, 12345678901234567890, 0.000001, 1e-6, 100, 2.1];
    for (const x of xs) {
      const s = formatReal(x);
      expect(s).toMatch(re);
      expect(parseRaw(s)).toBe(x);
    }
  });

  it('NaN·무한대는 거절', () => {
    expect(() => formatReal(NaN)).toThrow(RangeError);
    expect(() => formatReal(Infinity)).toThrow(RangeError);
    expect(() => formatReal(-Infinity)).toThrow(RangeError);
  });
});

describe('formatValue', () => {
  const s4 = miniSchema('IFC4');

  it('형식 있는 값', () => {
    expect(formatValue({ type: 'IfcLabel', value: 'EI60' }, s4)).toBe("IFCLABEL('EI60')");
    expect(formatValue({ type: 'IFCLABEL', value: '建筑' }, s4)).toBe("IFCLABEL('\\X2\\5EFA7B51\\X0\\')");
    expect(formatValue({ type: 'IFCREAL', value: 1.5 }, s4)).toBe('IFCREAL(1.5)');
    expect(formatValue({ type: 'IFCREAL', value: '1.25' }, s4)).toBe('IFCREAL(1.25)');
    expect(formatValue({ type: 'IFCLENGTHMEASURE', value: 2 }, s4)).toBe('IFCLENGTHMEASURE(2.)');
    expect(formatValue({ type: 'IFCBOOLEAN', value: true }, s4)).toBe('IFCBOOLEAN(.T.)');
    expect(formatValue({ type: 'IFCBOOLEAN', value: 'false' }, s4)).toBe('IFCBOOLEAN(.F.)');
    expect(formatValue({ type: 'IFCLOGICAL', value: 'unknown' }, s4)).toBe('IFCLOGICAL(.U.)');
    expect(formatValue({ type: 'IFCINTEGER', value: 3 }, s4)).toBe('IFCINTEGER(3)');
    expect(formatValue({ type: 'IFCCOUNTMEASURE', value: 3 }, s4)).toBe('IFCCOUNTMEASURE(3)');
    expect(formatValue({ type: 'IFCCOUNTMEASURE', value: 2.5 }, s4)).toBe('IFCCOUNTMEASURE(2.5)');
    expect(formatValue({ type: 'IFCLABEL', value: null }, s4)).toBe('$');
  });

  it('kernel이 같은 값으로 읽는다', () => {
    const v = parseRaw(formatValue({ type: 'IFCLENGTHMEASURE', value: 0.25 }, s4));
    expect(v).toBeInstanceOf(StepTyped);
    expect((v as StepTyped).type).toBe('IFCLENGTHMEASURE');
    expect((v as StepTyped).value).toBe(0.25);
  });

  it('틀린 값은 EditError', () => {
    const bad: [string, string | number | boolean, string][] = [
      ['IFCBOOLEAN', 'unknown', 'value.logical'],
      ['IFCINTEGER', 2.5, 'value.integer'],
      ['IFCREAL', 'abc', 'value.number'],
      ['IFCPOSITIVELENGTHMEASURE', 0, 'value.range'],
      ['IFCWALL', 'x', 'value.type'],
      ['IFCCOMPLEXNUMBER', 1, 'value.type'],
      ['not a type', 'x', 'value.type'],
    ];
    for (const [type, value, code] of bad) {
      try {
        formatValue({ type, value }, s4);
        expect.unreachable(type);
      } catch (e) {
        expect(e).toBeInstanceOf(EditError);
        expect((e as EditError).code).toBe(code);
      }
    }
  });

  it('스키마 표가 없으면 기본 표(…MEASURE는 REAL)', () => {
    expect(formatValue({ type: 'IFCTHERMALTRANSMITTANCEMEASURE', value: 0.3 })).toBe('IFCTHERMALTRANSMITTANCEMEASURE(0.3)');
    expect(formatValue({ type: 'IFCTIMESTAMP', value: 1700000000 })).toBe('IFCTIMESTAMP(1700000000)');
  });
});
