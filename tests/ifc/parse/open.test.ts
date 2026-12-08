import { describe, expect, it } from 'vitest';
import { SchemaError } from '../../../src/ifc/schema';
import ifc4Generated from '../../../src/ifc/schema/generated/ifc4';
import { IfcOpenError, openIfc, type OpenIfcOptions } from '../../../src/ifc/parse/open';
import { crc32 } from '../../../src/kernel/archive';
import { concat, enc, ifcText, loadMini } from './helpers';

const WALLS = `#1=IFCPROJECT('0YvctVUKr0kugbFTf53O9L',$,'P',$,$,$,$,$,$);
#2=IFCWALL('3vB2YO$MX4xv5uCqZZG05x',$,'Wall',$,$,$,$,$,.STANDARD.);
#3=IFCBUILDINGSTOREY('2ZaYfV1fn7BOe4AfB1wQmZ',$,'1F',$,$,$,$,$,.ELEMENT.,0.);
#4=IFCRELCONTAINEDINSPATIALSTRUCTURE('1aaaaaaaaaaaaaaaaaaaad',$,$,$,(#2),#3);`;
const IFC4 = enc(ifcText('IFC4', WALLS));
const mini: OpenIfcOptions = { loadSchema: loadMini };

async function pipe(b: Uint8Array, stream: CompressionStream): Promise<Uint8Array> {
  const out = await new Response(new Blob([b as Uint8Array<ArrayBuffer>]).stream().pipeThrough(stream)).arrayBuffer();
  return new Uint8Array(out);
}
const gzip = (b: Uint8Array) => pipe(b, new CompressionStream('gzip'));
const deflateRaw = (b: Uint8Array) => pipe(b, new CompressionStream('deflate-raw'));

interface ZipItem {
  name: string;
  data: Uint8Array;
  /** 압축한 바이트(method 8) — 없으면 저장 */
  packed?: Uint8Array;
  method?: number;
  flags?: number;
}
/** 작은 ZIP(저장·deflate) 만들기 */
function zip(items: ZipItem[]): Uint8Array {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const it of items) {
    const name = enc(it.name);
    const body = it.packed ?? it.data;
    const method = it.method ?? (it.packed ? 8 : 0);
    const crc = crc32(it.data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint16(4, 20, true);
    lh.setUint16(6, it.flags ?? 0, true);
    lh.setUint16(8, method, true);
    lh.setUint32(14, crc, true);
    lh.setUint32(18, body.length, true);
    lh.setUint32(22, it.data.length, true);
    lh.setUint16(26, name.length, true);
    locals.push(new Uint8Array(lh.buffer), name, body);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true);
    ch.setUint16(4, 20, true);
    ch.setUint16(6, 20, true);
    ch.setUint16(8, it.flags ?? 0, true);
    ch.setUint16(10, method, true);
    ch.setUint32(16, crc, true);
    ch.setUint32(20, body.length, true);
    ch.setUint32(24, it.data.length, true);
    ch.setUint16(28, name.length, true);
    ch.setUint32(42, offset, true);
    centrals.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + body.length;
  }
  const cd = concat(...centrals);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, items.length, true);
  end.setUint16(10, items.length, true);
  end.setUint32(12, cd.length, true);
  end.setUint32(16, offset, true);
  return concat(...locals, cd, new Uint8Array(end.buffer));
}

async function failure(input: Uint8Array, opts: OpenIfcOptions = mini): Promise<IfcOpenError> {
  try {
    await openIfc(input, opts);
  } catch (e) {
    expect(e).toBeInstanceOf(IfcOpenError);
    return e as IfcOpenError;
  }
  throw new Error('열렸다');
}

describe('openIfc — 읽기', () => {
  it('.ifc(ArrayBuffer): 판·저장소·진행률', async () => {
    const seen: string[] = [];
    const r = await openIfc(IFC4.slice().buffer, { ...mini, onProgress: (stage, f) => seen.push(`${stage}:${f}`) });
    expect(r.schemaId).toBe('IFC4');
    expect(r.warnings).toEqual([]);
    expect(r.containers).toEqual([]);
    expect(r.packedSize).toBe(IFC4.length);
    expect(r.store.relationsOf(2)).toEqual([4]);
    expect(r.store.attr(2, 'Name')).toBe('Wall');
    expect(seen[seen.length - 1]).toBe('index:1');
  });

  it('gzip', async () => {
    const seen: string[] = [];
    const r = await openIfc(await gzip(IFC4), { ...mini, onProgress: (stage) => seen.push(stage) });
    expect(r.containers).toEqual(['gzip']);
    expect(r.store.count).toBe(4);
    expect(seen).toContain('unpack');
  });

  it('.ifczip: 부스러기를 빼고 가장 큰 .ifc(저장·deflate), 여럿이면 알림', async () => {
    const small = enc(ifcText('IFC4', "#1=IFCWALL('3vB2YO$MX4xv5uCqZZG05x',$,'Small',$,$,$,$,$,$);"));
    const z = zip([
      { name: '__MACOSX/._big.ifc', data: enc('junk') },
      { name: 'small.ifc', data: small },
      { name: 'models/big.ifc', data: IFC4, packed: await deflateRaw(IFC4) },
      { name: 'readme.txt', data: enc('hello') },
    ]);
    const r = await openIfc(z, mini);
    expect(r.containers).toEqual(['zip']);
    expect(r.entry).toBe('models/big.ifc');
    expect(r.store.count).toBe(4);
    expect(r.warnings.map((w) => w.code)).toEqual(['zip-multiple']);
    expect(r.warnings[0]!.message).toContain('small.ifc');
    // 하나뿐이면 알림 없음, gzip 안 ZIP도
    const one = await openIfc(await gzip(zip([{ name: 'a.IFC', data: small }])), mini);
    expect(one.containers).toEqual(['gzip', 'zip']);
    expect(one.warnings).toEqual([]);
    expect(one.store.attr(1, 'Name')).toBe('Small');
  });
});

describe('openIfc — 거절(IFC 안내 글)', () => {
  it('빈 파일·IFC 아님·ifcXML·DATA 없음', async () => {
    expect((await failure(new Uint8Array(0))).code).toBe('empty');
    const not = await failure(enc('hello world'));
    expect(not.code).toBe('not-ifc');
    expect(not.message).toContain('.ifc');
    expect(not.message).not.toMatch(/STEP|\.stp/);
    expect((await failure(enc('<?xml version="1.0"?><ifcXML/>'))).code).toBe('ifcxml');
    expect((await failure(enc("ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nEND-ISO-10303-21;\n"))).code).toBe('no-data');
    expect((await failure(await gzip(new Uint8Array(0)))).code).toBe('empty');
  });

  it('ZIP: .ifc 없음·ifcXML만·암호·지원하지 않는 압축 방식 — STEP 글이 새지 않는다', async () => {
    const none = await failure(zip([{ name: 'readme.txt', data: enc('x') }, { name: 'plan.dwg', data: enc('x') }]));
    expect(none.code).toBe('zip-no-ifc');
    expect(none.message).toContain('readme.txt');
    expect((await failure(zip([{ name: 'm.ifcXML', data: enc('<x/>') }]))).code).toBe('ifcxml');
    const locked = await failure(zip([{ name: 'm.ifc', data: IFC4, flags: 1 }]));
    expect(locked.code).toBe('zip-encrypted');
    const bz = await failure(zip([{ name: 'm.ifc', data: IFC4, method: 12 }]));
    expect(bz.code).toBe('zip-method');
    for (const e of [none, locked, bz]) expect(e.message).not.toMatch(/STEP|\.stp/);
  });
});

describe('openIfc — 스키마', () => {
  it('IFC2X3·IFC4X3, IFC4X1은 IFC4X3로 경고, FILE_SCHEMA 없으면 IFC4로 경고', async () => {
    expect((await openIfc(enc(ifcText('IFC2X3', "#1=IFCWALL('3vB2YO$MX4xv5uCqZZG05x',$,'W',$,$,$,$,$);")), mini)).schemaId).toBe('IFC2X3');
    expect((await openIfc(enc(ifcText('IFC4X3_ADD2', WALLS)), mini)).schemaId).toBe('IFC4X3');
    const x1 = await openIfc(enc(ifcText('IFC4X1', WALLS)), mini);
    expect(x1.schemaId).toBe('IFC4X3');
    expect(x1.store.schemaId).toBe('IFC4X3');
    expect(x1.warnings.map((w) => w.code)).toEqual(['schema-alias']);
    const bare = await openIfc(enc(ifcText('IFC4', WALLS).replace("FILE_SCHEMA(('IFC4'));\n", '')), mini);
    expect(bare.schemaId).toBe('IFC4');
    expect(bare.warnings.map((w) => w.code)).toEqual(['schema-missing']);
  });

  it('모르는 스키마·표를 불러오지 못함', async () => {
    const bad = await failure(enc(ifcText('IFC2X2_FINAL', WALLS)));
    expect(bad.code).toBe('schema-unsupported');
    expect(bad.message).toContain('IFC2X2_FINAL');
    const missing = await failure(IFC4, {
      loadSchema: async () => {
        throw new SchemaError('unavailable', '표 없음');
      },
    });
    expect(missing.code).toBe('schema-unavailable');
  });

  it('잘린 파일·문법 오류 문장은 알림과 함께 연다', async () => {
    const cut = enc(ifcText('IFC4', WALLS).split('#4=')[0]! + "#4=IFCRELCONTAINEDINSPATIALSTRUCTURE('1aaa");
    const r = await openIfc(cut, mini);
    expect(r.store.truncated).toBe(true);
    expect(r.warnings.map((w) => w.code)).toContain('truncated');
    const bad = await openIfc(enc(ifcText('IFC4', `${WALLS}\n#5 GARBAGE;`)), mini);
    expect(bad.warnings).toContainEqual(expect.objectContaining({ code: 'skipped', count: 1 }));
  });

  it.skipIf(ifc4Generated === null)('기본 조회기(생성한 공식 IFC4 표)로 연다', async () => {
    const r = await openIfc(concat(IFC4));
    const s = r.store.schema;
    expect(s.table.names.length).toBe(776);
    expect(r.store.type(2)).toBe(s.code('IFCWALL'));
    expect(r.store.isA(2, 'IfcBuildingElement')).toBe(true);
    expect(r.store.attr(2, 'PredefinedType')).toMatchObject({ value: 'STANDARD' });
    expect(r.store.relationsOf(3)).toEqual([4]);
    expect(r.store.guid(2)).toBe('3vB2YO$MX4xv5uCqZZG05x');
    expect(r.store.byGuid('2ZaYfV1fn7BOe4AfB1wQmZ')).toBe(3);
  });
});
