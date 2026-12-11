import { PLATE_SIZE } from "./plate";

const PAPER = "#e8dfc8";
const INK = "#34313a";
const OCHRE = "#aa4729";
const BLUE = "#28678a";
/** 两张纸样与套到实物上的标记使用同一份计分位图。 */
export function drawPrint(canvas: HTMLCanvasElement, current: Uint8Array, target: Uint8Array, mode: "target" | "actual" | "overlay"): void {
  canvas.width=PLATE_SIZE;canvas.height=PLATE_SIZE;
  const ctx=canvas.getContext("2d")!;
  if(mode!=="overlay"){ctx.fillStyle=PAPER;ctx.fillRect(0,0,PLATE_SIZE,PLATE_SIZE);}
  for(let k=0;k<target.length;k++) {
    const x=k%PLATE_SIZE,y=Math.floor(k/PLATE_SIZE);
    const keep=current[k] && target[k],extra=current[k] && !target[k],lost=!current[k] && target[k];
    if(mode==="target"){if(!target[k])continue;ctx.fillStyle=INK;}
    else if(mode==="actual"){if(!(keep||extra||lost))continue;ctx.fillStyle=keep?INK:extra?OCHRE:BLUE;}
    else {if(!(extra||lost))continue;ctx.fillStyle=extra?"#ff794a":"#70deff";}
    ctx.fillRect(x,y,1,1);
  }
}
