import { isInked, type DitherMatrix } from "../vendor/matrices";
import { strikeWaves, type Layout, type Grain, type Island } from "./fracture";

export const PLATE_SIZE = 112;
export const PLATE_SPAN = 2.64;
export type Tool = Grain | 2;
export interface Plate {
  owners: number[][];
  dots: Uint8Array;
  yaw: number;
  pitch: number;
}
export interface Match {
  kept: number;
  extra: number;
  lost: number;
  percent: number;
}

/** 将每个裂片从指定角度压到同一张网版上，同时记录遮挡次序和原件明暗。 */
export function makePlate(layout: {islands: ReadonlyArray<Pick<Island,"id"|"geometry">>}, yaw: number, matrix: DitherMatrix, pitch = .025): Plate {
  const count = PLATE_SIZE ** 2;
  const owners: number[][] = Array.from({length: count}, () => []);
  const depths: number[][] = Array.from({length: count}, () => []);
  const tone = new Float32Array(count);
  const dots = new Uint8Array(count);
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const scale = PLATE_SIZE / PLATE_SPAN;
  for (const island of layout.islands) {
    const mesh = island.geometry;
    const projected = new Float32Array(mesh.positions.length);
    const light = new Float32Array(mesh.positions.length / 3);
    for (let i = 0; i < projected.length; i += 3) {
      const x = mesh.positions[i], y = mesh.positions[i + 1], z = mesh.positions[i + 2];
      const tilt = sp * y + cp * z;
      projected[i] = PLATE_SIZE / 2 + (cy * x + sy * tilt) * scale;
      projected[i + 1] = PLATE_SIZE / 2 - (cp * y - sp * z) * scale;
      projected[i + 2] = -sy * x + cy * tilt;
      const nx = mesh.normals[i], ny = mesh.normals[i+1], nz = mesh.normals[i+2];
      const t = sp * ny + cp * nz;
      light[i / 3] = Math.max(.27,Math.min(.96,.56 + .32 * (-(cy*nx+sy*t)*.65 + (cp*ny-sp*nz)*.72 + (-sy*nx+cy*t)*.65)));
    }
    const layer = new Float32Array(count).fill(-Infinity);
    const shades = new Float32Array(count);
    // 每个网点都在中心采样。前后表面投到一点时，需要同时清掉才会露出纸色。
    for (let i = 0; i < mesh.faces.length; i += 3) {
      const a = mesh.faces[i]*3, b = mesh.faces[i+1]*3, c = mesh.faces[i+2]*3;
      const ax = projected[a], ay = projected[a+1], bx = projected[b], by = projected[b+1], cx = projected[c], yy = projected[c+1];
      const den = (by-yy)*(ax-cx)+(cx-bx)*(ay-yy);
      if (Math.abs(den)<1e-7) continue;
      const x0 = Math.max(0,Math.ceil(Math.min(ax,bx,cx)-.5)), x1 = Math.min(PLATE_SIZE-1,Math.floor(Math.max(ax,bx,cx)-.5));
      const y0 = Math.max(0,Math.ceil(Math.min(ay,by,yy)-.5)), y1 = Math.min(PLATE_SIZE-1,Math.floor(Math.max(ay,by,yy)-.5));
      for (let y=y0; y<=y1; y++) for (let x=x0; x<=x1; x++) {
        const u=((by-yy)*(x+.5-cx)+(cx-bx)*(y+.5-yy))/den;
        const v=((yy-ay)*(x+.5-cx)+(ax-cx)*(y+.5-yy))/den;
        const w=1-u-v;
        if (u < 0 || v < 0 || w < 0) continue;
        const depth=u*projected[a+2]+v*projected[b+2]+w*projected[c+2], k=y*PLATE_SIZE+x;
        if (depth>layer[k]) {layer[k]=depth;shades[k]=u*light[a/3]+v*light[b/3]+w*light[c/3];}
      }
    }
    for (let k=0;k<count;k++) {
      if (layer[k]===-Infinity) continue;
      let slot=depths[k].findIndex(d=>layer[k]>d);
      if (slot<0) slot=depths[k].length;
      owners[k].splice(slot,0,island.id);depths[k].splice(slot,0,layer[k]);
      if (slot===0) tone[k]=shades[k];
    }
  }
  for (let k=0;k<count;k++) dots[k]=Number(isInked(matrix,k%PLATE_SIZE,Math.floor(k/PLATE_SIZE),tone[k]));
  return {owners,dots,yaw,pitch};
}

/** 把仍在台上的石片印到固定的网点上，不让转动镜头改变分数。 */
export function imprint(plate: Plate, alive: ReadonlySet<number>): Uint8Array {
  return plate.dots.map((ink,k)=> ink && plate.owners[k].some(id=>alive.has(id)) ? 1 : 0);
}

/** 以两张印样的交并比计算吻合度，多留和误删都会扣分。 */
export function comparePrints(current: Uint8Array, target: Uint8Array): Match {
  let kept=0, extra=0, lost=0;
  for(let k=0;k<current.length;k++) {
    if(current[k] && target[k]) kept++;
    else if(current[k]) extra++;
    else if(target[k]) lost++;
  }
  return {kept,extra,lost,percent:Math.floor(100*kept/Math.max(1,kept+extra+lost))};
}

/** 假设此后所有剩余的多墨都能敲净，计算该印面仍可达到的上限。 */
export function bestPossible(match: Match): number {
  return Math.floor(100 * match.kept / Math.max(1, match.kept + match.lost));
}

/** 点凿只取一块，另外两把凿子按网版上导通的接缝逐波传力。 */
export function cutWaves(layout: Layout, alive: ReadonlySet<number>, id: number, tool: Tool): number[][] {
  if (!alive.has(id)) return [];
  return tool===2 ? [[id]] : strikeWaves(layout,alive,id,layout.islands[id].center,tool);
}
