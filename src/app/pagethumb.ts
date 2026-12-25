/**
 * PDF 쪽의 내용(pdf.ts Page)을 작은 그림으로(95차 도면 묶음의 미리 보기). 저장할 쪽과 같은 명령을 그대로 읽어 그리므로 그림이 파일과 다를 수 없다. 부르는 것은 setdesk.ts.
 *
 * - 종이 1 mm가 화면의 점 하나보다 작아 글은 읽을 수 없다: 글의 자리에 회색 띠를 놓는다. 빗금은 긋지 않고 그 밑의 옅은 채움만 보인다. 가는 선은 점 하나의 0.6까지 굵게 그린다
 * - pdf.ts가 적는 명령만 안다: w J j d G g m l c h S f* · 글(BT … ET) · 빗금(q … Q)
 * - 일의 양: 쪽의 내용의 길이
 */
type Ctx = Pick<CanvasRenderingContext2D, 'setTransform' | 'fillRect' | 'beginPath' | 'moveTo' | 'lineTo' | 'bezierCurveTo' | 'closePath' | 'stroke' | 'fill' | 'setLineDash' | 'fillStyle' | 'strokeStyle' | 'lineWidth' | 'lineCap' | 'lineJoin'>;
const gray = (v: number): string => ((n) => `rgb(${n},${n},${n})`)(Math.round(v * 255));

/** 종이가 h(mm) 높이인 쪽의 내용을 1 mm = k점으로 */
export function paintPage(ctx: Ctx, body: string, w: number, h: number, k: number): void {
  ctx.setTransform(k, 0, 0, -k, 0, h * k);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.lineJoin = 'round';
  let stack: number[] = [];
  let shading = false;
  let fresh = true;
  ctx.beginPath();
  const point = (): [number, number] => {
    const [x, y] = stack.slice(-2) as [number, number];
    if (fresh) ctx.beginPath();
    fresh = false;
    stack = [];
    return [x, y];
  };
  // 첫 줄은 mm를 pt로 바꾸는 배율이다
  for (const line of body.split('\n').slice(1)) {
    if (shading || line.startsWith('q ')) {
      shading = !line.endsWith(' Q');
      continue;
    }
    if (line.startsWith('BT ')) {
      const at = /^BT (\S+) (\S+) (\S+) (\S+) (\S+) (\S+) Tm (.*) ET$/.exec(line);
      if (!at) continue;
      const [a, b, c, d, e, f] = at.slice(1, 7).map(Number) as [number, number, number, number, number, number];
      let [size, wide] = [0, 0];
      for (const [, own, hex, plain] of at[7]!.matchAll(/\/F\d+ (\S+) Tf|<([0-9a-f]*)> Tj|\(((?:\\.|[^\\)])*)\) Tj/g)) {
        if (own) size = Number(own);
        else wide += (hex === undefined ? plain!.replace(/\\(\d{3}|.)/g, 'x').length * 0.55 : (hex.length / 2) * 0.9) * size;
      }
      // 대문자의 높이는 글꼴 크기의 0.72다
      ctx.setTransform(k * a, -k * b, k * c, -k * d, k * e, (h - f) * k);
      ctx.fillStyle = 'rgb(150,150,150)';
      ctx.fillRect(0, size * 0.1, wide, size * 0.52);
      ctx.setTransform(k, 0, 0, -k, 0, h * k);
      continue;
    }
    let dash: number[] | null = null;
    for (const t of line.split(' ')) {
      const n = Number(t);
      if (t.startsWith('[')) dash = [];
      if (dash) {
        const own = t.replace(/[[\]]/g, '');
        if (own) dash.push(Number(own));
        if (t.endsWith(']')) (ctx.setLineDash(dash), (dash = null));
      } else if (Number.isFinite(n) && t) stack.push(n);
      else if (t === 'm') ctx.moveTo(...point());
      else if (t === 'l') ctx.lineTo(...point());
      else if (t === 'c') {
        const p = stack.slice(-6) as [number, number, number, number, number, number];
        stack = [];
        ctx.bezierCurveTo(...p);
      } else if (t === 'h') ctx.closePath();
      else if (t === 'S' || t === 'f*') {
        if (t === 'S') ctx.stroke();
        else ctx.fill('evenodd');
        fresh = true;
      } else {
        const v = stack.pop() ?? 0;
        if (t === 'w') ctx.lineWidth = Math.max(v, 0.6 / k);
        else if (t === 'J') ctx.lineCap = v ? 'round' : 'butt';
        else if (t === 'G') ctx.strokeStyle = gray(v);
        else if (t === 'g') ctx.fillStyle = gray(v);
        stack = [];
      }
    }
  }
}
