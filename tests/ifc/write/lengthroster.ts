/**
 * 길이 바꿔 적기의 자(59차): 길이가 드는 개체들을 손으로 적고, 길이인 수마다 `<mm 값>`으로 표를 붙였다(명세를 읽고 붙인 것이라 앱의 스키마 표와 따로다).
 * 같은 글을 아무 단위로나 적을 수 있어, 단위가 다른 파일을 합친 것과 처음부터 같은 단위로 적은 파일을 합친 것을 글로 견준다.
 * `<v^-1>`은 길이의 역수(다항 곡선의 계수), `~n`은 번호, `!n`은 GlobalId. 줄 앞은 그 줄을 쓰는 스키마(2 = IFC2X3, 4 = IFC4, x = IFC4X3)
 */
import { PER } from '../../app/house';

const LINES = `
24x|~1=IFCCARTESIANPOINT((<300>,<-450.5>))
24x|~2=IFCCARTESIANPOINT((<1000>,<0>,<12.5>))
24x|~3=IFCDIRECTION((0.6,0.8))
24x|~4=IFCDIRECTION((0.,0.,1.))
24x|~5=IFCDIRECTION((1.,0.,0.))
24x|~6=IFCAXIS2PLACEMENT3D(~2,~4,~5)
24x|~7=IFCAXIS2PLACEMENT2D(~1,~3)
24x|~8=IFCVECTOR(~3,<1>)
24x|~9=IFCLINE(~1,~8)
24x|~10=IFCTRIMMEDCURVE(~9,(IFCPARAMETERVALUE(0.),~1),(IFCPARAMETERVALUE(1500.)),.T.,.PARAMETER.)
24x|~11=IFCCIRCLE(~7,<250>)
24x|~12=IFCELLIPSE(~7,<250>,<125.75>)
24x|~13=IFCOFFSETCURVE2D(~9,<-20>,.F.)
24x|~14=IFCCOMPOSITECURVESEGMENT(.CONTINUOUS.,.T.,~10)
24x|~15=IFCCOMPOSITECURVE((~14),.F.)
24x|~16=IFCSWEPTDISKSOLID(~15,<12>,$,0.,1.)
24x|~17=IFCPOINTONCURVE(~15,0.5)
24x|~18=IFCPLANE(~6)
24x|~19=IFCRECTANGULARTRIMMEDSURFACE(~18,<0>,<-10>,<500>,<400>,.T.,.T.)
24x|~20=IFCPOINTONSURFACE(~18,<25>,<35>)
4x|~21=IFCCYLINDRICALSURFACE(~6,<750>)
4x|~22=IFCRECTANGULARTRIMMEDSURFACE(~21,0.25,<10>,1.5,<300>,.T.,.T.)
4x|~23=IFCSPHERICALSURFACE(~6,<750>)
4x|~24=IFCPCURVE(~23,~27)
4x|~25=IFCCARTESIANPOINT((0.5,0.25))
4x|~26=IFCVECTOR(~3,2.)
4x|~27=IFCLINE(~25,~26)
4x|~28=IFCPCURVE(~18,~9)
24x|~29=IFCARBITRARYOPENPROFILEDEF(.CURVE.,$,~10)
24x|~30=IFCSURFACEOFLINEAREXTRUSION(~29,~6,~4,<3000>)
24x|~31=IFCRECTANGULARTRIMMEDSURFACE(~30,0.,0.,1500.,0.5,.T.,.T.)
4x|~32=IFCBSPLINECURVEWITHKNOTS(1,(~1,~33),.UNSPECIFIED.,.F.,.F.,(2,2),(0.,1.5),.UNSPECIFIED.)
24x|~33=IFCCARTESIANPOINT((<0>,<7>))
4|~34=IFCCARTESIANPOINTLIST3D(((<0>,<1>,<2>),(<1000>,<-0.5>,<12.5>)))
x|~34=IFCCARTESIANPOINTLIST3D(((<0>,<1>,<2>),(<1000>,<-0.5>,<12.5>)),('3.','1000.'))
4x|~35=IFCTRIANGULATEDFACESET(~34,((0.,0.,1.),(0.,1.,0.)),.T.,((1,2,1)),$)
24x|~36=IFCCARTESIANTRANSFORMATIONOPERATOR2D($,$,~37,0.5)
24x|~37=IFCCARTESIANPOINT((0.25,0.5))
2|~38=IFCIMAGETEXTURE(.T.,.T.,.TEXTURE.,~36,'a.png')
4x|~38=IFCIMAGETEXTURE(.T.,.T.,$,~36,$,'a.png')
24x|~39=IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,~2,2.5,$)
24x|~40=IFCCURVESTYLEFONTPATTERN(<5>,<2.5>)
24x|~41=IFCCURVESTYLEFONT('x',(~40))
2|~42=IFCCURVESTYLE('x',~41,IFCPOSITIVELENGTHMEASURE(<0.35>),$)
4x|~42=IFCCURVESTYLE('x',~41,IFCPOSITIVELENGTHMEASURE(<0.35>),$,$)
24x|~43=IFCFILLAREASTYLEHATCHING(~42,IFCPOSITIVELENGTHMEASURE(<10>),$,~1,0.75)
24x|~44=IFCTEXTSTYLEFONTMODEL('x',('Arial'),$,$,$,IFCLENGTHMEASURE(<2.5>))
24x|~45=IFCTEXTSTYLETEXTMODEL(IFCRATIOMEASURE(0.5),$,$,IFCLENGTHMEASURE(<1.5>),IFCDESCRIPTIVEMEASURE('3. mm #1'),$,$)
24x|~46=IFCPROPERTYSINGLEVALUE('1000.',$,IFCLENGTHMEASURE(<1234.5>),$)
24x|~47=IFCPROPERTYSINGLEVALUE('cm',$,IFCPOSITIVELENGTHMEASURE(30.),~60)
24x|~48=IFCPROPERTYSINGLEVALUE('수',$,IFCREAL(3000.),$)
24x|~49=IFCPROPERTYSINGLEVALUE('넓이',$,IFCAREAMEASURE(12.),$)
24x|~50=IFCPROPERTYSINGLEVALUE('글',$,IFCTEXT('3000. mm, IFCLENGTHMEASURE(5.), it''s (<'),$)
2|~51=IFCPROPERTYBOUNDEDVALUE('사이',$,IFCLENGTHMEASURE(<10>),IFCLENGTHMEASURE(<1>),$)
4x|~51=IFCPROPERTYBOUNDEDVALUE('사이',$,IFCLENGTHMEASURE(<10>),IFCLENGTHMEASURE(<1>),$,IFCLENGTHMEASURE(<5>))
24x|~52=IFCPROPERTYLISTVALUE('줄',$,(IFCLENGTHMEASURE(<10>),IFCLENGTHMEASURE(<20>)),$)
2|~53=IFCPROPERTYTABLEVALUE('표',$,(IFCLENGTHMEASURE(<10>),IFCLENGTHMEASURE(<20>)),(IFCLENGTHMEASURE(1.),IFCLENGTHMEASURE(2.)),$,$,~60)
4x|~53=IFCPROPERTYTABLEVALUE('표',$,(IFCLENGTHMEASURE(1.),IFCLENGTHMEASURE(2.)),(IFCLENGTHMEASURE(<10>),IFCLENGTHMEASURE(<20>)),$,~60,$,$)
24x|~54=IFCPROPERTYENUMERATION('E',(IFCLENGTHMEASURE(<10>),IFCLENGTHMEASURE(<20>)),$)
24x|~55=IFCPROPERTYENUMERATION('F',(IFCLENGTHMEASURE(1.)),~60)
24x|~56=IFCPROPERTYENUMERATEDVALUE('고름',$,(IFCLENGTHMEASURE(<10>)),~54)
24x|~57=IFCPROPERTYENUMERATEDVALUE('cm로 고름',$,(IFCLENGTHMEASURE(1.)),~55)
2|~58=IFCQUANTITYLENGTH('w',$,$,<900>)
4x|~58=IFCQUANTITYLENGTH('w',$,$,<900>,$)
2|~59=IFCQUANTITYLENGTH('w',$,~60,9.)
4x|~59=IFCQUANTITYLENGTH('w',$,~60,9.,$)
24x|~60=IFCSIUNIT(*,.LENGTHUNIT.,.CENTI.,.METRE.)
2|~61=IFCTABLEROW((IFCLENGTHMEASURE(<10>),IFCLENGTHMEASURE(<4>),IFCLABEL('5.')),.F.)
4x|~61=IFCTABLEROW((IFCLENGTHMEASURE(<10>),IFCLENGTHMEASURE(4.),IFCLENGTHMEASURE(<6>)),.F.)
2|~62=IFCTABLE('T',(~61))
4x|~62=IFCTABLE('T',(~61),(~63,~64))
4x|~63=IFCTABLECOLUMN($,$,$,$,$)
4x|~64=IFCTABLECOLUMN($,$,$,~60,$)
24x|~65=IFCTIMESERIESVALUE((IFCLENGTHMEASURE(<10>)))
24x|~66=IFCTIMESERIESVALUE((IFCLENGTHMEASURE(4.)))
24x|~67=IFCREGULARTIMESERIES('t',$,$,$,.CONTINUOUS.,.MEASURED.,$,$,60.,(~65))
24x|~68=IFCREGULARTIMESERIES('t',$,$,$,.CONTINUOUS.,.MEASURED.,$,~60,60.,(~66))
24x|~69=IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(5.),~60)
24x|~70=IFCREINFORCINGBAR(!70,$,'r',$,$,$,$,$,'S',<16>,0.0002,<4500>,.MAIN.,$)
2|~71=IFCDOOR(!71,$,'d',$,$,$,$,$,<2100>,<900>)
4x|~71=IFCDOOR(!71,$,'d',$,$,$,$,$,<2100>,<900>,$,$,$)
2|~72=IFCMATERIALLAYER($,<120>,$)
4x|~72=IFCMATERIALLAYER($,<120>,$,$,$,$,100)
2|~73=IFCMATERIALLAYERSET((~72),$)
4x|~73=IFCMATERIALLAYERSET((~72),$,$)
2|~74=IFCMATERIALLAYERSETUSAGE(~73,.AXIS2.,.POSITIVE.,<-60>)
4x|~74=IFCMATERIALLAYERSETUSAGE(~73,.AXIS2.,.POSITIVE.,<-60>,<3000>)
4x|~75=IFCSURFACEREINFORCEMENTAREA('x',(<1>,<2>),$,0.1)
4x|~76=IFCREINFORCINGBARTYPE(!76,$,'t',$,$,$,$,$,$,.MAIN.,<16>,0.0002,<4500>,$,'A',(IFCLENGTHMEASURE(<20>),IFCPLANEANGLEMEASURE(1.5)))
24x|~77=IFCSITE(!77,$,'s',$,$,$,$,$,.ELEMENT.,(37,30,15,500),(127,1,2),<38500>,$,$)
4x|~78=IFCMETRIC('m',$,.HARD.,$,$,$,$,.LESSTHAN.,$,IFCLENGTHMEASURE(<15>),$)
4x|~79=IFCSTRUCTURALLOADCONFIGURATION('n',(~80),((<1>),(<2>)))
24x|~80=IFCSTRUCTURALLOADLINEARFORCE('x',1.,2.,3.,$,$,$)
24x|~81=IFCRELCONNECTSSTRUCTURALMEMBER(!81,$,$,$,$,$,$,$,<10>,$)
x|~82=IFCCLOTHOID(~6,<3000>)
x|~83=IFCCURVESEGMENT(.CONTINUOUS.,~6,IFCLENGTHMEASURE(<0>),IFCNONNEGATIVELENGTHMEASURE(<500>),~82)
x|~84=IFCPOINTBYDISTANCEEXPRESSION(IFCLENGTHMEASURE(<100>),<1>,$,<-2>,~85)
x|~85=IFCGRADIENTCURVE((~83),.F.,~86,$)
x|~86=IFCCOMPOSITECURVE((~83),.F.)
x|~87=IFCPOLYNOMIALCURVE(~6,(<3>,1.,<0.002^-1>),(0.,0.5),$)
x|~88=IFCALIGNMENTHORIZONTALSEGMENT($,$,~1,0.5,<0>,<-5000>,<1200>,$,.CLOTHOID.)
x|~89=IFCOPENCROSSPROFILEDEF(.CURVE.,$,.T.,(<100>,<200>),(0.1,0.2),$,$)
24x|~91=IFCLIGHTSOURCEPOSITIONAL('l',~92,$,$,~2,<1000>,1.,0.,0.)
24x|~92=IFCCOLOURRGB($,0.1,0.2,0.3)
24x|~93=IFCVIRTUALGRIDINTERSECTION((~94,~94),(<10>,<20>))
24x|~94=IFCGRIDAXIS('A',~9,.T.)
2|~95=IFCCRANERAILFSHAPEPROFILEDEF(.AREA.,$,~7,<100>,<60>,<3>,<10>,<11>,<12>,<13>,<14>,$)
2|~96=IFCISHAPEPROFILEDEF(.AREA.,'H',~7,<200>,<400>,<8>,<13>,<16>)
4x|~96=IFCISHAPEPROFILEDEF(.AREA.,'H',~7,<200>,<400>,<8>,<13>,<16>,$,$)
24x|~97=IFCEXTRUDEDAREASOLID(~96,~6,~4,<3000>)
`;
export type Unit = keyof typeof PER;
/** 수 하나를 REAL의 글로 */
export const real = (v: number): string => String(v).replace(/^(-?\d+)(?!.*\.)/, '$1.').replace('e', 'E');
/** 번호와 표를 푼다. 손으로 덧붙이는 줄에도 쓴다 */
export const written = (text: string, unit: Unit): string => text.replace(/<([-\d.]+)(?:\^(-?\d+))?>/g, (_, v: string, p = '1') => real(Number((Number(v) / PER[unit] ** Number(p)).toPrecision(15)))).replace(/~(\d+)/g, (_, n: string) => `#${90000 + Number(n)}`).replace(/!(\d+)/g, (_, n: string) => `'3roster${n.padStart(15, '0')}'`);
export const roster = (schema: string, unit: Unit): string => {
  const mark = schema === 'IFC2X3' ? '2' : schema === 'IFC4' ? '4' : 'x';
  return LINES.trim().split('\n').flatMap((l) => (l.slice(0, l.indexOf('|')).includes(mark) ? [`${written(l.slice(l.indexOf('|') + 1), unit)};`] : [])).join('\n');
};
/** 파일의 끝에 줄을 더한다 */
export const append = (text: string, more: string): string => text.replace('\nENDSEC;\nEND-', `\n${more}\nENDSEC;\nEND-`);

/** 문자열 밖의 글을 수와 수가 아닌 것으로 가른다(짝수째가 글, 홀수째가 수) */
export const split = (text: string): string[] => {
  const held: string[] = [];
  const bare = text.replace(/'(?:[^']|'')*'|"[^"]*"/g, (t) => `\u0001${held.push(t) - 1}\u0002`);
  return bare.split(/((?<![\w#\u0001])[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?)/).map((t, i) => (i % 2 ? t : t.replace(/\u0001(\d+)\u0002/g, (_, n: string) => held[Number(n)]!)));
};
/** 두 글이 수 말고는 같고 수도 slack(비)까지 같다. 견준 수의 개수를 준다 */
export function sameNumbers(got: string, want: string, slack: number): { numbers: number; wrong: string[] } {
  const [a, b] = [split(got), split(want)];
  const wrong: string[] = a.length === b.length ? [] : [`조각의 수 ${a.length} · ${b.length}`];
  for (let i = 0; i < Math.min(a.length, b.length) && wrong.length < 5; i++) {
    const [x, y] = [a[i]!, b[i]!];
    if (i % 2 ? Math.abs(Number(x) - Number(y)) > slack * Math.abs(Number(y)) : x !== y) wrong.push(`${a[i - 1]?.slice(-60)}[${x}] · [${y}]`);
  }
  return { numbers: a.length >> 1, wrong };
}
