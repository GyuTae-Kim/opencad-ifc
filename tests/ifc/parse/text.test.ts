import { describe, expect, it } from 'vitest';
import { openIfc } from '../../../src/ifc/parse/open';
import { decodeIfcString, decodeLegacy, guessLegacyEncoding, ifcRawDecoder } from '../../../src/ifc/parse/text';
import { concat, enc, ifcText, loadMini } from './helpers';

const lat = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const GBK_JIANZHU = [0xbd, 0xa8, 0xd6, 0xfe]; // 建筑
const GBK_QIANGTI = [0xc7, 0xbd, 0xcc, 0xe5]; // 墙体
const CP949_GEOSIL = [0xb0, 0xc5, 0xbd, 0xc7]; // 거실

/** 따옴표 글들을 담은 작은 파일 바이트(글은 바이트 그대로) */
function fileWith(...strings: number[][]): Uint8Array {
  const parts: Uint8Array[] = [enc("ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n")];
  strings.forEach((s, k) => parts.push(enc(`#${k + 1}=IFCWALL('0000000000000000000${String(k).padStart(3, '0')}',$,'`), Uint8Array.from(s), enc("',$,$,$,$,$,$);\n")));
  parts.push(enc('ENDSEC;\nEND-ISO-10303-21;\n'));
  return concat(...parts);
}
const dec = (s: string) => {
  const b = lat(s);
  return decodeIfcString(b, 0, b.length);
};

describe('IFC 문자열 이스케이프(kernel decodeStepString)', () => {
  it('\\X2\\ 한자·한글, \\X4\\, \\S\\, \\P?\\, \\X\\hh, 따옴표·역빗금', () => {
    expect(dec('\\X2\\5EFA7B51\\X0\\')).toBe('建筑');
    expect(dec('\\X2\\AC70C2E4\\X0\\ 01')).toBe('거실 01');
    expect(dec('\\X4\\0001F60000005EFA\\X0\\')).toBe('😀建');
    expect(dec('Gr\\S\\v\\S\\_e')).toBe('Größe'); // v+128 = ö, _+128 = ß
    expect(dec('\\PB\\\\S\\9')).toBe('š'); // \PB\ = ISO 8859-2, 0x39+0x80 = 0xB9
    expect(dec('caf\\X\\E9 \\X\\C4')).toBe('café Ä');
    expect(dec("it''s \\\\ ok")).toBe("it's \\ ok");
  });

  it('날 UTF-8은 그대로', () => {
    const b = enc('建筑 거실 Größe');
    expect(decodeIfcString(b, 0, b.length)).toBe('建筑 거실 Größe');
  });
});

describe('날 바이트(UTF-8이 아님) — 파일 단위 글자표 추정', () => {
  it('GBK(중국 도구) → GB18030', () => {
    const f = fileWith(GBK_JIANZHU, GBK_QIANGTI, [0x31, 0x46, 0x20, ...GBK_QIANGTI]);
    expect(guessLegacyEncoding(f)).toBe('gb18030');
    const raw = ifcRawDecoder(f);
    expect(raw(Uint8Array.from(GBK_JIANZHU))).toBe('建筑');
    expect(raw(Uint8Array.from([0x31, 0x46, 0x20, ...GBK_QIANGTI]))).toBe('1F 墙体');
  });

  it('CP949(국내 도구) → 한글', () => {
    const f = fileWith(CP949_GEOSIL, [...CP949_GEOSIL, 0x20, 0x31]);
    expect(guessLegacyEncoding(f)).toBe('cp949');
    expect(ifcRawDecoder(f)(Uint8Array.from(CP949_GEOSIL))).toBe('거실');
  });

  it('Latin(유럽 도구) → windows-1252: ß 뒤 ASCII·붙은 ö ß 한 자·°도 한자로 깨지지 않는다', () => {
    const words = ['Außenwand', 'Größe', '20°C', 'Café \u0080'];
    const f = fileWith(...words.map((w) => [...lat(w.replace('\u0080', '\x80'))]));
    expect(guessLegacyEncoding(f)).toBe('windows-1252');
    const raw = ifcRawDecoder(f);
    expect(raw(lat('Außenwand'))).toBe('Außenwand');
    expect(raw(lat('Größe'))).toBe('Größe');
    expect(raw(lat('20°C'))).toBe('20°C');
    expect(raw(Uint8Array.from([0x80]))).toBe('€'); // windows-1252(Latin-1이 아님)
    // 한 글만 있어도 같다
    expect(guessLegacyEncoding(fileWith([...lat('Größe')]))).toBe('windows-1252');
  });

  it('UTF-8 글·주석 속 글은 표본이 아니다, 표본이 없으면 windows-1252', () => {
    expect(guessLegacyEncoding(fileWith([...enc('建筑')]))).toBe('windows-1252');
    const commented = concat(enc("ISO-10303-21;\n/* '"), Uint8Array.from(CP949_GEOSIL), enc("' */\nDATA;\n#1=IFCX('"), Uint8Array.from(GBK_JIANZHU), enc("');\n#2=IFCX('"), Uint8Array.from(GBK_QIANGTI), enc("');\nENDSEC;\n"));
    expect(guessLegacyEncoding(commented)).toBe('gb18030');
  });

  it('정한 글자표로 엄격하게 풀리지 않으면 GB18030 → windows-1252', () => {
    expect(decodeLegacy(Uint8Array.from(GBK_JIANZHU), 'cp949')).toBe('쉔蓼'); // CP949로 풀리면 그대로(추정이 맞을 때만 이 길)
    expect(decodeLegacy(Uint8Array.from([0x81, 0xa1]), 'cp949')).toBe('仭'); // CP949 엄격 실패 → GB18030
    expect(decodeLegacy(Uint8Array.from([0xc9, 0xcf]), 'cp949')).toBe('上'); // CP949 사용자 정의 칸 → GB18030
    expect(decodeLegacy(Uint8Array.from([0x81, 0x40]), 'cp949')).toBe('丂'); // CP949 앞 바이트 뒤 ASCII → GB18030
    expect(decodeLegacy(Uint8Array.from([0x41, 0xff]), 'gb18030')).toBe('Aÿ'); // GB18030 엄격 실패 → windows-1252
    expect(decodeLegacy(Uint8Array.from(GBK_JIANZHU), 'windows-1252')).toBe('½¨Öþ');
  });
});

describe('저장소를 거친 글(열기 → attr)', () => {
  it('이스케이프·날 UTF-8·날 GBK 이름', async () => {
    const data = concat(
      enc(
        ifcText(
          'IFC4',
          `#1=IFCWALL('1aaaaaaaaaaaaaaaaaaaaa',$,'\\X2\\5EFA7B51\\X0\\',$,$,$,$,$,$);
#2=IFCWALL('1aaaaaaaaaaaaaaaaaaaab',$,'벽-01',$,$,$,$,$,$);
#3=IFCWALL('1aaaaaaaaaaaaaaaaaaaac',$,'@@@@',$,$,$,$,$,$);
#4=IFCWALL('1aaaaaaaaaaaaaaaaaaaad',$,'####',$,$,$,$,$,$);`,
        ),
      ),
    );
    // @@@@·####를 GBK 바이트로 바꿔 넣는다(인코더 없이)
    const at = (needle: string) => new TextDecoder('latin1').decode(data).indexOf(needle);
    data.set(GBK_JIANZHU, at("'@@@@'") + 1);
    data.set(GBK_QIANGTI, at("'####'") + 1);
    const { store } = await openIfc(data, { loadSchema: loadMini });
    expect(store.attr(1, 'Name')).toBe('建筑');
    expect(store.attr(2, 'Name')).toBe('벽-01');
    expect(store.attr(3, 'Name')).toBe('建筑');
    expect(store.attr(4, 'Name')).toBe('墙体');
  });
});
