/**
 * GLB의 extras에 담는 속성·수량·재질·분류(61차 — ifc/model/extras.ts·glbextras.ts)
 */
import { describe, expect, it } from 'vitest';
import { round } from './extrasround';

describe('GLB의 extras에 담은 속성은', () => {
  it('IFC에 적힌 값·단위와 같고 속성 패널의 값과도 같다. 더한 것을 빼면 담지 않은 파일과 같다(글·수·참거짓·열거·목록·범위·표·묶음·겹친 이름, 형식·재질·분류를 함께 쓰는 요소, 겹친 파일, 먼 좌표)', async () => {
    const seen: Record<string, number> = {};
    let [nodes, skipped, types, values] = [0, 0, 0, 0];
    for (let seed = 1; seed <= 6; seed++) {
      const x = await round(seed, 12);
      if (x.bad.length) expect(x.bad.slice(0, 3), `씨앗 ${seed}`).toEqual([]);
      for (const [k, c] of Object.entries(x.seen)) seen[k] = (seen[k] ?? 0) + c;
      nodes += x.nodes;
      skipped += x.skipped;
      types += x.types;
      values += x.values;
    }
    expect([nodes, skipped, types, values]).toMatchInlineSnapshot(`
      [
        143,
        0,
        64,
        1646,
      ]
    `);
    expect(Object.keys(seen).sort()).toMatchInlineSnapshot(`
      [
        "bool",
        "both",
        "class of both",
        "complex",
        "enum",
        "enum bool",
        "enum real",
        "enum text",
        "int",
        "length",
        "list",
        "logical",
        "material of both",
        "material of type",
        "no end",
        "none",
        "one end",
        "qto",
        "range",
        "real",
        "ref",
        "shared set",
        "shared type",
        "single",
        "spatial set",
        "table",
        "text",
        "twin",
        "unit",
        "unnamed type",
      ]
    `);
  });
});
