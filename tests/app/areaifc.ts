/** 시험이 IFC 글을 적는 도구(91차): 줄 번호와 단위와 배치와 기둥꼴 */
export type P2 = [number, number];

export class CutTool {
  ctx = '$';
  private readonly lines: string[] = [];
  private n = 1;
  /** 파일의 단위 하나가 몇 mm의 몫인지 */
  constructor(private readonly k: number) {}
  readonly add = (t: string): string => `#${this.lines.push(`#${this.lines.length + 1}=${t};`)}`;
  readonly id = (): string => `'${String(this.n++).padStart(22, '0')}'`;
  readonly R = (v: number): string => (Number.isInteger(v) ? `${v}.` : String(v).includes('e') ? v.toFixed(15) : String(v));
  readonly L = (v: number): string => this.R(Number((v * this.k).toPrecision(15)));
  readonly text = (s: string): string => `'${s.replace(/[^\x20-\x7e]/g, (c) => `\\X2\\${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}\\X0\\`)}'`;
  readonly point = (p: readonly number[]): string => this.add(`IFCCARTESIANPOINT((${p.map(this.L)}))`);
  readonly way = (p: readonly number[]): string => this.add(`IFCDIRECTION((${p.map(this.R)}))`);
  readonly place = (p: readonly number[], x: readonly number[] = [1, 0, 0]): string => this.add(`IFCAXIS2PLACEMENT3D(${this.point(p)},${this.way([0, 0, 1])},${this.way(x)})`);
  readonly local = (to: string, axis: string): string => this.add(`IFCLOCALPLACEMENT(${to},${axis})`);
  readonly shape = (item: string): string => this.add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${this.add(`IFCSHAPEREPRESENTATION(${this.ctx},'Body','SweptSolid',(${item}))`)}))`);
  /** 위에서 본 고리들(바깥, 구멍…)을 z에서 h만큼 세운 것 */
  prism([outer, ...voids]: readonly (readonly P2[])[], z: number, h: number): string {
    const line = (p: readonly P2[]): string => this.add(`IFCPOLYLINE((${[...p, p[0]!].map(this.point)}))`);
    const area = voids.length ? `IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,$,${line(outer!)},(${voids.map(line)}))` : `IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${line(outer!)})`;
    return this.add(`IFCEXTRUDEDAREASOLID(${this.add(area)},${this.place([0, 0, z])},${this.way([0, 0, 1])},${this.L(h)})`);
  }
  file(): string {
    return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('a.ifc','2026-12-26T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${this.lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
  }
}
