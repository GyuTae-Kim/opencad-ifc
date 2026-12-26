/** 속성 표(105차)의 시험이 쓰는 것: 표(mm)에서 짓는 작은 IFC, 저장한 IFC의 속성을 앱과 따로 읽기, 엑셀이 다시 적은 꼴의 .xlsx */
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

/** 벽들: 형식 T의 세트(FireRating EI 30 · Load TRUE)를 셋이 물려받고, 셋이 세트 하나(Mark 0012 · Width 200 · Status)를 함께 쓴다. 넷째는 이름이 같은 세트가 둘이다. 다섯째는 층에 들지 않고, 넷째의 앞 세트를 함께 쓴다 */
export function cellIfc(schema: 'IFC4' | 'IFC2X3' = 'IFC4'): { text: string; walls: number[]; type: number } {
  const lines: string[] = [];
  const add = (s: string): string => `#${lines.push(`#${lines.length + 1}=${s};`)}`;
  let g = 0;
  const id = (): string => `'${String(++g).padStart(22, '0')}'`;
  const old = schema === 'IFC2X3';
  const oh = add(`IFCOWNERHISTORY(${add(`IFCPERSONANDORGANIZATION(${add("IFCPERSON($,'a',$,$,$,$,$,$)")},${add("IFCORGANIZATION($,'o',$,$,$)")},$)`)},${add("IFCAPPLICATION(#2,'1','x','x')")},$,.ADDED.,$,$,$,1600000000)`);
  const metre = add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)');
  const project = add(`IFCPROJECT(${id()},${oh},'P',$,$,$,$,(${add('IFCGEOMETRICREPRESENTATIONCONTEXT($,$,3,$,$,$)')}),${add(`IFCUNITASSIGNMENT((${add('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)')}))`)})`);
  const floor = add(`IFCBUILDINGSTOREY(${id()},${oh},'1F',$,$,$,$,$,.ELEMENT.,0.)`);
  add(`IFCRELAGGREGATES(${id()},${oh},$,$,${project},(${floor}))`);
  const one = (name: string, value: string, unit = '$'): string => add(`IFCPROPERTYSINGLEVALUE('${name}',$,${value},${unit})`);
  const set = (name: string, ...props: string[]): string => add(`IFCPROPERTYSET(${id()},${oh},'${name}',$,(${props}))`);
  const status = add("IFCPROPERTYENUMERATION('S',(IFCLABEL('NEW'),IFCLABEL('EXISTING')),$)");
  const type = add(`IFCWALLTYPE(${id()},${oh},'T',$,$,(${set('Pset_WallCommon', one('FireRating', "IFCLABEL('EI 30')"), one('LoadBearing', 'IFCBOOLEAN(.T.)'))}),$,$,$,.STANDARD.)`);
  const walls = Array.from({ length: 5 }, (_, i) => add(`${old ? 'IFCWALLSTANDARDCASE' : 'IFCWALL'}(${id()},${oh},'W${i + 1}',$,$,$,$,'${i + 1}'${old ? '' : ',.STANDARD.'})`));
  add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${id()},${oh},$,$,(${walls.slice(0, 4)}),${floor})`);
  add(`IFCRELDEFINESBYTYPE(${id()},${oh},$,$,(${walls.slice(0, 3)}),${type})`);
  const tie = (own: string[], p: string): string => add(`IFCRELDEFINESBYPROPERTIES(${id()},${oh},$,$,(${own}),${p})`);
  tie(walls.slice(0, 3), set('Data', one('Mark', "IFCIDENTIFIER('0012')"), one('Width', 'IFCLENGTHMEASURE(200.)'), add(`IFCPROPERTYENUMERATEDVALUE('Status',$,(IFCLABEL('NEW')),${status})`), add("IFCPROPERTYLISTVALUE('Tags',$,(IFCLABEL('A'),IFCLABEL('B')),$)")));
  const twin = [set('Data', one('Mark', "IFCIDENTIFIER('1-2')"), one('Width', 'IFCLENGTHMEASURE(0.3)', metre)), set('Data', one('Mark', "IFCIDENTIFIER('B')"), one('Width', 'IFCLENGTHMEASURE(999.)'))];
  // 앞의 것은 넷째와 다섯째가 함께 쓴다
  tie([walls[3]!, walls[4]!], twin[0]!);
  tie([walls[3]!], twin[1]!);
  const n = (ref: string): number => Number(ref.slice(1));
  return {
    text: `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('a.ifc','2026-01-01T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('${schema}'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`,
    walls: walls.map(n),
    type: n(type),
  };
}

/** 저장한 IFC에서 요소가 가진 「세트.속성」의 글들(관계의 번호 차례, 형식의 것은 끝에 T를 붙인다) */
export function propsIn(text: string, element: number): string[] {
  const at = new Map([...text.matchAll(/^#(\d+)=([A-Z0-9]+)\((.*)\);$/gm)].map((m) => [Number(m[1]), { type: m[2]!, args: m[3]! }]));
  const refs = (s: string): number[] => [...s.replace(/'(?:[^']|'')*'/g, '').matchAll(/#(\d+)/g)].map((m) => Number(m[1]));
  const read = (p: number, tail = ''): string[] => refs(at.get(p)!.args).filter((x) => at.get(x)!.type.startsWith('IFCPROPERTY')).map((x) => ((a) => `${/^'[^']*',#\d+,'([^']*)'/.exec(at.get(p)!.args)![1]}.${a.slice(1).replace(/',\$,/, ' ').replace(/,\$$/, '')}${tail}`)(at.get(x)!.args));
  const own: string[] = [];
  let typed: string[] = [];
  for (const [, { type, args }] of [...at].sort((a, b) => a[0] - b[0])) {
    const ids = refs(args);
    if (!ids.slice(1, -1).includes(element)) continue;
    if (type === 'IFCRELDEFINESBYPROPERTIES') own.push(...read(ids.at(-1)!));
    if (type === 'IFCRELDEFINESBYTYPE') typed = refs(at.get(ids.at(-1)!)!.args).slice(1).flatMap((p) => read(p, ' T'));
  }
  return [...own, ...typed];
}

export function unzip(b: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  let end = b.length - 22;
  while (b.readUInt32LE(end) !== 0x06054b50) end--;
  let at = b.readUInt32LE(end + 16);
  for (let n = b.readUInt16LE(end + 10); n > 0; n--) {
    const [long, from] = [b.readUInt16LE(at + 28), b.readUInt32LE(at + 42)];
    const start = from + 30 + b.readUInt16LE(from + 26) + b.readUInt16LE(from + 28);
    const raw = b.subarray(start, start + b.readUInt32LE(at + 20));
    out.set(b.toString('utf8', at + 46, at + 46 + long), (b.readUInt16LE(at + 10) ? inflateRawSync(raw) : raw).toString('utf8'));
    at += 46 + long + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return out;
}
export function zip(files: readonly (readonly [string, string])[]): Buffer {
  const [parts, list]: [Buffer[], Buffer[]] = [[], []];
  let at = 0;
  for (const [name, s] of files) {
    const [data, n] = [Buffer.from(s), Buffer.from(name)];
    const body = deflateRawSync(data);
    const [head, own] = [Buffer.alloc(30), Buffer.alloc(46)];
    head.writeUInt32LE(0x04034b50, 0);
    own.writeUInt32LE(0x02014b50, 0);
    for (const [b, o] of [[head, 0], [own, 2]] as const) {
      b.writeUInt16LE(8, 8 + o);
      b.writeUInt32LE(crc32(data), 14 + o);
      b.writeUInt32LE(body.length, 18 + o);
      b.writeUInt32LE(data.length, 22 + o);
      b.writeUInt16LE(n.length, 26 + o);
    }
    own.writeUInt32LE(at, 42);
    parts.push(head, n, body);
    list.push(own, n);
    at += 30 + n.length + body.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...list, end]);
}

/** 앱이 낸 시트의 칸: 「값|모양」(모양은 xlsx.ts LOOK). 적지 않은 칸은 「|0」, 모양 없이 적은 글은 「|t」 */
export const cellsIn = (xml: string): string[][] =>
  [...xml.matchAll(/<row r="\d+">(.*?)<\/row>/gs)].map((r) => {
    const out: string[] = [];
    for (const m of r[1]!.matchAll(/<c r="([A-Z]+)\d+"(?: s="(\d)")?(?: t="inlineStr")?(?:\/>|>(?:<v>(.*?)<\/v>|<is><t xml:space="preserve">(.*?)<\/t><\/is>)<\/c>)/gs)) {
      const at = [...m[1]!].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
      while (out.length < at) out.push('|0');
      out.push(`${m[3] ?? m[4] ?? ''}|${m[2] ?? (m[4] === undefined ? 0 : 't')}`);
    }
    return out;
  });

export type Typed = string | number | boolean | null | { date: number } | { error: string } | { formula: string };
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** 엑셀이 다시 저장한 꼴: 함께 쓰는 글(서식으로 나뉜 것과 읽는 법까지), 빈 칸은 적지 않음, 이름 공간을 붙인 요소, 날짜는 서식의 수 */
export function excelBook(sheets: readonly { name: string; rows: readonly (readonly Typed[])[]; hidden?: boolean }[]): ArrayBuffer {
  const shared: string[] = [];
  const cell = (v: Typed, at: string): string => {
    if (v === null) return '';
    if (typeof v === 'number') return `<x:c r="${at}"><x:v>${v}</x:v></x:c>`;
    if (typeof v === 'boolean') return `<x:c r="${at}" t="b"><x:v>${Number(v)}</x:v></x:c>`;
    if (typeof v === 'string') return `<x:c r="${at}" t="s"><x:v>${shared.push(v) - 1}</x:v></x:c>`;
    return 'date' in v ? `<x:c r="${at}" s="1"><x:v>${v.date}</x:v></x:c>` : 'error' in v ? `<x:c r="${at}" t="e"><x:v>${v.error}</x:v></x:c>` : `<x:c r="${at}" t="str"><x:f>A1&amp;"x"</x:f><x:v>${esc(v.formula)}</x:v></x:c>`;
  };
  const N = 'http://schemas.openxmlformats.org';
  const R = `${N}/officeDocument/2006/relationships`;
  const body = sheets.map((s) => `<x:worksheet xmlns:x="${N}/spreadsheetml/2006/main"><x:sheetData>${s.rows.map((r, k) => (r.length ? `<x:row r="${k + 1}">${r.map((v, i) => cell(v, `${String.fromCharCode(65 + i)}${k + 1}`)).join('')}</x:row>` : '')).join('')}</x:sheetData></x:worksheet>`);
  const text = (s: string): string => (s.length > 3 ? `<r><t>${esc(s.slice(0, 2))}</t></r><r><rPr><b/></rPr><t xml:space="preserve">${esc(s.slice(2))}</t></r><rPh sb="0" eb="1"><t>カナ</t></rPh>` : `<t xml:space="preserve">${esc(s)}</t>`);
  const b = zip([
    ['_rels/.rels', `<Relationships><Relationship Id="a" Type="${R}/officeDocument" Target="/book/main.xml"/></Relationships>`],
    ['book/main.xml', `<workbook xmlns:r="${R}"><sheets>${sheets.map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="s${i}"/>`).join('')}</sheets></workbook>`],
    ['book/_rels/main.xml.rels', `<Relationships>${sheets.map((_, i) => `<Relationship Id="s${i}" Type="${R}/worksheet" Target="s${i}.xml"/>`).join('')}<Relationship Id="t" Type="${R}/sharedStrings" Target="t.xml"/><Relationship Id="y" Type="${R}/styles" Target="y.xml"/></Relationships>`],
    ['book/y.xml', '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="[>100]yyyy&quot;년&quot; m"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>'],
    ...body.map((x, i) => [`book/s${i}.xml`, x] as const),
    ['book/t.xml', `<sst>${shared.map((s) => `<si>${text(s)}</si>`).join('')}</sst>`],
  ]);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
}
