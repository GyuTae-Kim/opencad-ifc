import { describe, expect, it } from 'vitest';
import { compressGuid, expandGuid, isValidGuid, newGuid } from '../../../src/ifc/write';
import { StepFile } from '../../../src/kernel/part21';
import { load } from './helpers';

describe('IFC GUID', () => {
  it('공개 시험 값', () => {
    expect(compressGuid('f70dd363-bfe3-495d-84a0-2c02dcb7d4d2')).toBe('3t3TDZl_D9NOIWB0BSjzJI');
    expect(compressGuid('{F70DD363-BFE3-495D-84A0-2C02DCB7D4D2}')).toBe('3t3TDZl_D9NOIWB0BSjzJI');
    expect(expandGuid('3t3TDZl_D9NOIWB0BSjzJI')).toBe('f70dd363-bfe3-495d-84a0-2c02dcb7d4d2');
  });

  it('끝값', () => {
    expect(compressGuid('00000000-0000-0000-0000-000000000000')).toBe('0000000000000000000000');
    expect(compressGuid('ffffffff-ffff-ffff-ffff-ffffffffffff')).toBe('3$$$$$$$$$$$$$$$$$$$$$');
  });

  it('새 GUID는 22글자, 첫 글자 0~3, 되돌리면 같은 UUID', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const g = newGuid();
      expect(isValidGuid(g)).toBe(true);
      expect('0123').toContain(g[0]);
      expect(compressGuid(expandGuid(g))).toBe(g);
      seen.add(g);
    }
    expect(seen.size).toBe(200);
  });

  it('꼴 검사', () => {
    expect(isValidGuid('3t3TDZl_D9NOIWB0BSjzJI')).toBe(true);
    expect(isValidGuid('4t3TDZl_D9NOIWB0BSjzJI')).toBe(false);
    expect(isValidGuid('3t3TDZl_D9NOIWB0BSjzJ')).toBe(false);
    expect(isValidGuid('3t3TDZl_D9NOIWB0BSjz-I')).toBe(false);
    expect(() => compressGuid('not-a-uuid')).toThrow();
    expect(() => expandGuid('bad')).toThrow();
  });

  it('시험 파일의 GlobalId가 모두 올바르다', () => {
    for (const name of ['wall-ifc2x3.ifc', 'wall-ifc4.ifc', 'road-ifc4x3.ifc']) {
      const f = new StepFile(load(name));
      for (const id of f.allIds()) {
        const e = f.get(id)!;
        const g = e.args[0];
        if (typeof g === 'string' && g.length === 22) expect(isValidGuid(g), `${name} #${id}`).toBe(true);
      }
    }
  });
});
