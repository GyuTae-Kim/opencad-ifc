/** 기운 땅(134차)의 시험이 쓰는 지형: thermhouse.ts가 적은 파일에 세모 그물 하나를 지형으로 더한다. 점은 건물의 좌표(mm)다 */
type P3 = readonly [number, number, number];
export interface LandMesh {
  points: readonly P3[];
  /** 세모마다 점의 차례 셋(0부터) */
  tris: readonly (readonly [number, number, number])[];
  name?: string;
  /** IfcSite면 대지의 형상으로, 아니면 그 클래스의 요소로 */
  cls?: 'SITE' | 'GEOGRAPHICELEMENT' | 'BUILDINGELEMENTPROXY';
}
const PER = { mm: 1, m: 1e-3, ft: 1 / 304.8 } as const;
export function withLand(text: string, { points, tris, name = '지형', cls = 'GEOGRAPHICELEMENT' }: LandMesh, unit: keyof typeof PER = 'mm'): string {
  const ref = (r: RegExp): string => r.exec(text)![1]!;
  const [ctx, home, project, hall, floor] = [/(#\d+)=IFCGEOMETRICREPRESENTATIONCONTEXT/, /=IFCBUILDING\('\d+',\$,'A',\$,\$,(#\d+)/, /(#\d+)=IFCPROJECT\(/, /(#\d+)=IFCBUILDING\(/, /(#\d+)=IFCBUILDINGSTOREY\(/].map(ref) as [string, string, string, string, string];
  let n = (text.match(/^#\d+=/gm) ?? []).length;
  const lines: string[] = [];
  const add = (s: string): string => (lines.push(`#${++n}=${s};`), `#${n}`);
  const real = (v: number): string => ((t) => (Number.isInteger(t) ? `${t}.` : String(t).includes('e') ? t.toFixed(15) : String(t)))(Number((v * PER[unit]).toPrecision(15)));
  const code = (s: string): string => `'${s.replace(/[^\x20-\x7e]/g, (c) => `\\X2\\${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}\\X0\\`)}'`;
  const mesh = add(`IFCTRIANGULATEDFACESET(${add(`IFCCARTESIANPOINTLIST3D((${points.map((p) => `(${p.map(real)})`)}))`)},$,$,(${tris.map((t) => `(${t.map((i) => i + 1)})`)}),$)`);
  const shape = add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${ctx},'Body','Tessellation',(${mesh}))`)}))`);
  const id = (): string => `'L${String(n).padStart(21, '0')}'`;
  if (cls === 'SITE') {
    const site = add(`IFCSITE(${id()},$,${code(name)},$,$,${home},${shape},$,.ELEMENT.,$,$,$,$,$)`);
    add(`IFCRELAGGREGATES(${id()},$,$,$,${project},(${site}))`);
    // 건물은 이 대지의 것이 된다
    return put(text.replace(new RegExp(`(IFCRELAGGREGATES\\('\\d+',\\$,\\$,\\$,)${project},\\(${hall}\\)`), `$1${site},(${hall})`), lines);
  }
  const own = add(`IFC${cls}(${id()},$,${code(name)},$,$,${home},${shape},$,${cls === 'GEOGRAPHICELEMENT' ? '.TERRAIN.' : '$'})`);
  add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${id()},$,$,$,(${own}),${floor})`);
  return put(text, lines);
}
const put = (text: string, lines: readonly string[]): string => text.replace(/\nENDSEC;\nEND-ISO/, `\n${lines.join('\n')}\nENDSEC;\nEND-ISO`);
