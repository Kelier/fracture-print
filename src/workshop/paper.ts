import {PLATE_SIZE} from "../sculpt/plate";
import {isInked} from "../vendor/matrices";
import {stampShape} from "./pieces";
import {SEAMS,type Transfer} from "./rules";

export const BIRD_PLAN:Transfer[]=[
  {stone:0,x:38,y:40,turn:7,flip:false},{stone:1,x:75,y:40,turn:1,flip:true}
];
const GRAPH=[[.24,.14],[.76,.14],[.26,.40],[.74,.40],[.20,.65],[.80,.65],[.28,.88],[.72,.88]];
export type StampShape=ReturnType<typeof stampShape>;
/** 印纸上预先刻好鸟喙、细身和尾羽，两翼留给实际脱落的冠石。 */
export function birdPrint(shapes:StampShape[],transfers:readonly Transfer[]):Uint8Array{
  const out=new Uint8Array(PLATE_SIZE**2);
  for(let y=0;y<PLATE_SIZE;y++)for(let x=0;x<PLATE_SIZE;x++){
    const u=x-56,v=y-59;
    const body=((u+v*.25)/7.7)**2+(v/21)**2<1;
    const head=((x-62)/6)**2+((y-39)/6)**2<1;
    const beak=x>=63&&x<77&&Math.abs(y-38+(x-63)*.16)<(77-x)*.20;
    const tail=y>68&&y<91&&Math.abs(x-54+(y-68)*.34)<(91-y)*.23;
    if((body||head||beak||tail)&&isInked("bayer4",x,y,.87))out[y*PLATE_SIZE+x]=1;
  }
  for(const stamp of transfers){
    const shape=shapes[stamp.stone];if(!shape||shape.width<=0)continue;
    const s=54/Math.max(shape.width,shape.height),a=stamp.turn*Math.PI/4;
    for(let y=Math.max(0,stamp.y-40);y<Math.min(PLATE_SIZE,stamp.y+41);y++)for(let x=Math.max(0,stamp.x-40);x<Math.min(PLATE_SIZE,stamp.x+41);x++){
      const dx=x-stamp.x,dy=y-stamp.y;
      const u=Math.floor(((dx*Math.cos(a)+dy*Math.sin(a))*(stamp.flip?-1:1))/s+shape.width/2);
      const v=Math.floor((-dx*Math.sin(a)+dy*Math.cos(a))/s+shape.height/2);
      if(u>=0&&v>=0&&u<shape.width&&v<shape.height&&shape.mask[v*shape.width+u]&&isInked("bayer4",x,y,.81))out[y*PLATE_SIZE+x]=1;
    }
  }
  return out;
}
/** 在印纸上印出两翼的套准十字，让点击定位也能达到准确落点。 */
export function registration(canvas:HTMLCanvasElement):void{
  const ctx=canvas.getContext("2d")!;ctx.strokeStyle="#985b36";ctx.lineWidth=.9;
  for(const {x,y} of BIRD_PLAN){ctx.beginPath();ctx.moveTo(x-3,y);ctx.lineTo(x+3,y);ctx.moveTo(x,y-3);ctx.lineTo(x,y+3);ctx.stroke();}
}
/** 将纸上点击吸附到近邻的套准点，保留远处自由盖印。 */
export function registerPoint(x:number,y:number):[number,number]{
  const mark=BIRD_PLAN.find(t=>Math.hypot(t.x-x,t.y-y)<8);
  return mark?[mark.x,mark.y]:[Math.round(Math.max(0,Math.min(111,x))),Math.round(Math.max(0,Math.min(111,y)))];
}
/** 画出真实传播图。钉的位置取边的中点，受保留的眉骨用蓝色印出。 */
export function crackMap(canvas:HTMLCanvasElement,pins:readonly number[],broken:readonly number[]):void{
  canvas.width=420;canvas.height=204;const ctx=canvas.getContext("2d")!,w=canvas.width,h=canvas.height;
  ctx.fillStyle="#e8dfc8";ctx.fillRect(0,0,w,h);
  SEAMS.forEach(([a,b],i)=>{
    const [x,y]=GRAPH[a],[xx,yy]=GRAPH[b],mx=(x+xx)/2*w,my=(y+yy)/2*h;
    ctx.beginPath();ctx.moveTo(x*w,y*h);ctx.lineTo(xx*w,yy*h);ctx.strokeStyle=pins.includes(i)?"#9e5836":"#876f51";ctx.lineWidth=2.5;ctx.setLineDash(pins.includes(i)?[4,6]:[]);ctx.stroke();ctx.setLineDash([]);
    ctx.beginPath();ctx.arc(mx,my,10,0,Math.PI*2);ctx.fillStyle=pins.includes(i)?"#8e4a2d":"#e0c7a3";ctx.fill();
    ctx.font="bold 13px system-ui";ctx.fillStyle=pins.includes(i)?"#fff3db":"#453931";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText(String(i+1),mx,my);
  });
  GRAPH.forEach(([x,y],i)=>{
    ctx.fillStyle=broken.includes(i)?"#aa9d89":i>=6?"#2d6483":i<4?"#ae612e":"#63554b";
    ctx.beginPath();ctx.arc(x*w,y*h,11,0,Math.PI*2);ctx.fill();ctx.font="bold 12px system-ui";ctx.fillStyle="#fff2d9";ctx.fillText("ABCDEFGH"[i],x*w,y*h);
  });
}
/** 从纸上最近一个金缝编号或石块字母解析输入。 */
export function graphHit(x:number,y:number,edge:boolean):number{
  const pts=edge?SEAMS.map(([a,b])=>[(GRAPH[a][0]+GRAPH[b][0])/2,(GRAPH[a][1]+GRAPH[b][1])/2]):GRAPH;
  let index=-1,nearest=24;pts.forEach(([u,v],i)=>{const distance=Math.hypot((u-x)*420,(v-y)*204);if(distance<nearest){nearest=distance;index=i;}});return index;
}
/** 绘出六个探位与各自实际测得的衰减曲线，可静音判读。 */
export function echoMap(canvas:HTMLCanvasElement,samples:readonly number[],distances:readonly number[]):void{
  canvas.width=420;canvas.height=206;const ctx=canvas.getContext("2d")!;ctx.fillStyle="#e8dfc8";ctx.fillRect(0,0,420,206);
  for(let i=0;i<6;i++){
    const x=14+(i%3)*137,y=15+Math.floor(i/3)*96,record=samples.indexOf(i),seen=record>=0;
    ctx.strokeStyle="#a79b87";ctx.lineWidth=1;ctx.strokeRect(x,y,118,77);
    ctx.fillStyle="#423b3a";ctx.font="16px serif";ctx.fillText("ABCDEF"[i],x+8,y+19);
    ctx.font="13px system-ui";ctx.fillStyle=seen?"#306f6a":"#7a7168";const d=distances[record];ctx.fillText(seen?["空鸣","长回声","短回声","实音"][d]:"待探",x+31,y+19);
    ctx.beginPath();for(let j=0;j<102;j++){const amplitude=seen?Math.exp(-j/(9+(3-d)*12))*Math.sin(j*(.42+d*.17))*21:0;const xx=x+8+j,yy=y+48+amplitude;if(j===0)ctx.moveTo(xx,yy);else ctx.lineTo(xx,yy);}
    ctx.strokeStyle=seen?"#31706b":"#b6aa94";ctx.lineWidth=2;ctx.stroke();
  }
}
