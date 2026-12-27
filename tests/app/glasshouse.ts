/** 유리벽(`IfcCurtainWall`)을 창으로 세는 시험과 견줌이 쓰는 덧붙임(113차): assetIfc가 적은 글에서 이름이 맞는 판에 불투명한 색을 준다(색이 없는 판은 비치는 처음 색이다) */
export function painted(text: string, name: RegExp): string {
  const rows = new Map([...text.matchAll(/^#(\d+)=(.*);$/gm)].map((m) => [m[1]!, m[2]!]));
  const ref = (s: string | undefined, k: number): string => [...(s ?? '').matchAll(/#(\d+)/g)][k]?.[1] ?? '';
  let id = Math.max(...[...rows.keys()].map(Number));
  const add: string[] = [];
  const put = (t: string): string => (add.push(`#${++id}=${t};`), `#${id}`);
  const color = put('IFCSURFACESTYLERENDERING(' + put('IFCCOLOURRGB($,0.4,0.4,0.4)') + ',0.,$,$,$,$,$,$,.NOTDEFINED.)');
  const style = put(`IFCSURFACESTYLE($,.BOTH.,(${color}))`);
  for (const row of rows.values()) {
    const said = /^IFC\w+\('[^']*',\$,'([^']*)',(?:\$|'[^']*'),(?:\$|'[^']*'),#\d+,#(\d+)/.exec(row);
    if (!said || !name.test(said[1]!)) continue;
    // IfcProductDefinitionShape → IfcShapeRepresentation(맥락, …, 항목들)
    const rep = rows.get(ref(rows.get(said[2]!), 0));
    put(`IFCSTYLEDITEM(#${ref(rep, 1)},(${style}),$)`);
  }
  return text.replace(/\nENDSEC;\nEND-ISO/, `\n${add.join('\n')}\nENDSEC;\nEND-ISO`);
}
