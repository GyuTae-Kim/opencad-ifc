/** kernel part21.ts에 IFC 쪽이 덧붙인 API(StepFileOptions·maxId·span·argSpans·forEachRef·dataRange·slot·typeIndices·decodeRaw·index) */
import { describe, expect, it } from 'vitest';
import { COMPLEX_TYPE, decodeStepString, StepFile } from '../../../src/kernel/part21';
import { enc } from './helpers';

const TEXT = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION((''),'2;1');
FILE_NAME('a.ifc','',(''),(''),'','','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1= IFCCARTESIANPOINT((0.,1.5,-2.E-3));
#2=IFCWALL('2O2Fr$t4X7Zf8NOew3FLOH',#9,'Wall, (A) ''x'' #7',$, /* 주석 #8, */ $,#3,(#4,#5),.STANDARD.,IFCLABEL('t#6'),"0FF",());
#3=IFCREL(#2,((#1,#4),(#5)),IFCREFERENCE(#1),*);
#9=(A_PART(#1) B_PART() C_PART(#2,#3));
#10=IFCEMPTY();
#11=IFCGAPS(,);
#700=IFCLAST('end');
ENDSEC;
END-ISO-10303-21;
`;
const bytes = enc(TEXT);
const f = new StepFile(bytes);
const str = (s: number, e: number) => new TextDecoder().decode(bytes.subarray(s, e));

describe('kernel 덧붙임 — 바이트 범위', () => {
  it('maxId·slot·typeIndices', () => {
    expect(f.maxId).toBe(700);
    expect(f.slot(1)).toBe(0);
    expect(f.slot(700)).toBe(f.count - 1);
    expect(f.slot(4)).toBe(-1);
    const nos = f.typeIndices();
    expect(f.typeNames[nos[f.slot(2)]!]).toBe('IFCWALL');
    expect(nos[f.slot(9)]).toBe(COMPLEX_TYPE);
  });

  it('span: `#n=…;` 문장 전체', () => {
    expect(str(...f.span(1)!)).toBe('#1= IFCCARTESIANPOINT((0.,1.5,-2.E-3));');
    expect(str(...f.span(700)!)).toBe("#700=IFCLAST('end');");
    expect(str(...f.span(9)!)).toBe('#9=(A_PART(#1) B_PART() C_PART(#2,#3));');
    expect(f.span(4)).toBeNull();
  });

  it('argSpans: 문자열 속 쉼표·괄호·따옴표, 주석, 중첩 목록, 형식 있는 값, 빈 목록', () => {
    const sp = f.argSpans(2)!;
    const args = [];
    for (let k = 0; k < sp.length; k += 2) args.push(str(sp[k]!, sp[k + 1]!));
    expect(args).toEqual(["'2O2Fr$t4X7Zf8NOew3FLOH'", '#9', "'Wall, (A) ''x'' #7'", '$', '$', '#3', '(#4,#5)', '.STANDARD.', "IFCLABEL('t#6')", '"0FF"', '()']);
    expect(Array.from(f.argSpans(2, 1)!)).toEqual(Array.from(sp.subarray(0, 2)));
    expect(f.argSpans(10)!.length).toBe(0);
    const gaps = f.argSpans(11)!;
    expect(gaps.length).toBe(4);
    expect(gaps[0]).toBe(gaps[1]);
    expect(f.argSpans(9)).toBeNull(); // 복합
    expect(f.argSpans(4)).toBeNull();
  });

  it('dataRange·headerRange', () => {
    const [ds, de] = f.dataRange;
    expect(str(ds, de).trim().startsWith('#1=')).toBe(true);
    expect(str(ds, de).trim().endsWith("#700=IFCLAST('end');")).toBe(true);
    expect(str(de, de + 6)).toBe('ENDSEC');
    const [hs, he] = f.headerRange;
    expect(str(hs, he).trim().startsWith('FILE_DESCRIPTION')).toBe(true);
    expect(str(he, he + 6)).toBe('ENDSEC');
    const none = new StepFile(enc('ISO-10303-21;\nHEADER;\nENDSEC;\nEND-ISO-10303-21;\n'));
    expect(none.dataRange).toEqual([0, 0]);
    expect(none.maxId).toBe(0);
  });

  it('잘린 파일: DATA 끝은 파일 길이, 마지막 문장 span·argSpans는 있는 데까지', () => {
    const cut = enc("ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\n#1=IFCX('a',#2);\n#2=IFCY('b',(#1,");
    const g = new StepFile(cut);
    expect(g.truncated).toBe(true);
    expect(g.dataRange[1]).toBe(cut.length);
    expect(g.span(2)![1]).toBe(cut.length);
    const sp = g.argSpans(2)!;
    expect(sp.length).toBe(4);
    expect(new TextDecoder().decode(cut.subarray(sp[2]!, sp[3]!))).toBe('(#1,');
  });
});

describe('kernel 덧붙임 — forEachRef', () => {
  const refs = (id: number) => {
    const out: [number, number][] = [];
    f.forEachRef(id, (r, a) => out.push([r, a]));
    return out;
  };
  it('참조와 맨 바깥 인자 번호(문자열·주석·2진 안은 무시)', () => {
    expect(refs(2)).toEqual([
      [9, 1],
      [3, 5],
      [4, 6],
      [5, 6],
    ]);
    expect(refs(3)).toEqual([
      [2, 0],
      [1, 1],
      [4, 1],
      [5, 1],
      [1, 2],
    ]);
    expect(refs(1)).toEqual([]);
    expect(refs(4)).toEqual([]);
  });
  it('복합 인스턴스는 부분마다 인자 번호를 이어 센다', () => {
    expect(refs(9)).toEqual([
      [1, 0],
      [2, 2],
      [3, 3],
    ]);
  });
});

describe('kernel 덧붙임 — 선택 사항', () => {
  it('onProgress: 늘어나며 끝에 1', () => {
    const parts = ['ISO-10303-21;HEADER;ENDSEC;DATA;'];
    for (let i = 1; i <= 120_000; i++) parts.push(`#${i}=IFCCARTESIANPOINT((${i}.,0.,0.));`);
    parts.push('ENDSEC;END-ISO-10303-21;');
    const seen: number[] = [];
    const g = new StepFile(enc(parts.join('\n')), { onProgress: (x) => seen.push(x) });
    expect(g.count).toBe(120_000);
    expect(seen.length).toBeGreaterThan(2);
    expect(seen[seen.length - 1]).toBe(1);
    for (let k = 1; k < seen.length; k++) expect(seen[k]!).toBeGreaterThanOrEqual(seen[k - 1]!);
  });

  it('cacheLimit: 상한을 넘으면 캐시를 비운다', () => {
    const g = new StepFile(bytes, { cacheLimit: 1 });
    const a = g.get(1);
    expect(g.get(1)).toBe(a);
    g.get(2);
    expect(g.get(1)).not.toBe(a);
    expect(g.get(1)).toEqual(a);
  });

  it('compact: 정렬·비정렬·같은 번호에서 보통 모드와 같은 답', () => {
    const unsorted = enc("ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\n#5=IFCA('five');\n#2=IFCA('two');\n#900000000=IFCA('far');\n#2=IFCA('two again');\n#7=IFCA('seven');\nENDSEC;\nEND-ISO-10303-21;\n");
    for (const src of [bytes, unsorted]) {
      const plain = new StepFile(src);
      const small = new StepFile(src, { compact: true });
      for (const id of [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 700, 701, 900000000, 900000001]) {
        expect(small.has(id)).toBe(plain.has(id));
        expect(small.slot(id)).toBe(plain.slot(id));
        expect(small.get(id)).toEqual(plain.get(id));
      }
    }
    // 같은 번호가 둘이면 예전처럼 마지막 것
    expect(new StepFile(unsorted, { compact: true }).get(2)!.args[0]).toBe('two again');
  });

  it('decodeRaw: UTF-8이 아닌 날 바이트만 넘긴다(주지 않으면 예전 그대로 Latin-1)', () => {
    const raw = new Uint8Array([...enc("ISO-10303-21;\nHEADER;\nFILE_NAME('"), 0xe9, ...enc("','',(''),(''),'','','');\nENDSEC;\nDATA;\n#1=IFCA('"), 0xc0, 0xc1, ...enc("','é');\nENDSEC;\nEND-ISO-10303-21;\n")]);
    const seen: number[][] = [];
    const g = new StepFile(raw, { decodeRaw: (b) => (seen.push([...b]), `<${b.length}>`) });
    expect(g.header.name).toBe('<1>');
    expect(g.get(1)!.args.slice(0, 2)).toEqual(['<2>', 'é']);
    expect(seen).toEqual([[0xe9], [0xc0, 0xc1]]);
    expect(new StepFile(raw).get(1)!.args[0]).toBe('ÀÁ');
    const b = new Uint8Array([0x61, 0xff, 0x62]);
    expect(decodeStepString(b, 0, 3, undefined, () => 'X')).toBe('X');
    expect(decodeStepString(b, 0, 3)).toBe('aÿb');
  });
});

// 74차: 큰 파일의 형상을 나눠 만드는 워커는 파일을 다시 훑지 않고 색인의 사본을 받는다(worker/crew.ts)
describe('다 훑은 색인을 넘겨받은 StepFile', () => {
  const all = (x: StepFile): unknown => [
    [x.count, x.skipped, x.truncated, x.maxId, x.dataRange, x.headerRange, x.header],
    [0, 1, 2, 3, 9, 10, 11, 700, 701].map((id) => [x.has(id), x.slot(id), x.typeOf(id), x.partNames(id), x.get(id), x.span(id), x.argSpans(id)]),
    [x.idsOfType('ifcwall'), x.idsOfType('B_PART'), [...x.typeCounts()]],
  ];
  it('다시 훑지 않고 같은 답을 한다: 밀집 표, 큰 번호의 Map, 이분 탐색 모두', () => {
    const far = enc(TEXT.replace('#700=', '#4000000='));
    const cases: [Uint8Array, ConstructorParameters<typeof StepFile>[1]][] = [
      [bytes, {}],
      [far, {}],
      [enc(TEXT.replace('#1= IFC', '#12= IFC')), { compact: true }],
    ];
    const differ = cases.flatMap(([b, opts], k) => {
      const index = structuredClone(new StepFile(b, opts).index);
      // 바이트를 훑으면 진행을 알린다
      let scanned = 0;
      const again = new StepFile(b, { ...opts, index, onProgress: () => scanned++ });
      return scanned === 0 && JSON.stringify(all(again)) === JSON.stringify(all(new StepFile(b, opts))) ? [] : [k];
    });
    expect(differ).toEqual([]);
  });
  it('형식 이름을 바이트로 먼저 찾아도 소문자와 이름이 비슷한 형식을 가린다', () => {
    const names = ['IFCWALL', 'ifcwall', 'IFCWALK', 'IFCWALL', 'IfcWall', 'IFCWAL', 'IFCWALLS', 'IFCWALK'];
    const x = new StepFile(enc(`DATA;\n${names.map((n, k) => `#${k + 1}=${n}();`).join('\n')}\nENDSEC;\n`));
    expect(names.map((_, k) => x.typeOf(k + 1))).toEqual(names.map((n) => n.toUpperCase()));
    expect(x.typeNames).toEqual(['IFCWALL', 'IFCWALK', 'IFCWAL', 'IFCWALLS']);
  });
});
