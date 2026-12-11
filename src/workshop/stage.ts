import {createRenderer,type Body,type Camera} from "../sculpt/render";
import {createEffects} from "../sculpt/effects";
import {cutGeometry,massCenter,randomSource,type Vec} from "../sculpt/fracture";
import type {Piece,Workpiece} from "./pieces";

export interface Marker {id:number;at:Vec;text:string;label:string;selected?:boolean}
interface Ring {at:Vec;born:number;distance:number}
const EMPTY=new Set<number>();
/** 独立的实物展台，五种试题共享相机、真实网格拾取和飞片动画。 */
export function createBench(host:HTMLElement,hit:(id:number)=>void,mark:(id:number)=>void){
  const renderer=createRenderer(host),fx=createEffects(host.querySelector<HTMLCanvasElement>(".ws-fx")!);
  const layer=host.querySelector<HTMLCanvasElement>(".ws-lines")!,buttons=host.querySelector<HTMLElement>(".ws-marks")!;
  const ctx=layer.getContext("2d")!,reduced=matchMedia("(prefers-reduced-motion: reduce)");
  const camera:Camera={yaw:0,pitch:0,zoom:1,shakeX:0,shakeY:0};
  let work:Workpiece,hidden=false,frame=0,last=0,uid=1,heat=0;
  let stageWidth=1,stageHeight=1;
  let solids:Body[]=[],flying:Body[]=[],markers:Marker[]=[],rings:Ring[]=[];
  let wires:Array<[Vec,Vec,boolean]>=[],lamp:number|null=null,selected=new Set<number>();
  const delayed:{at:number;id:number}[]=[];
  /** 为网格建立一个可运动刚体。 */
  function body(part:Piece):Body{
    return {uid:uid++,island:part.id,mesh:part.geometry,center:part.center,off:[0,0,0],angle:[0,0,0],velocity:[0,0,0],spin:[0,0,0],state:"solid",delay:0,born:0,heat:0,exposed:true};
  }
  /** 静止时只安排一帧。 */
  function wake():void{if(!hidden&&!frame){last=performance.now();frame=requestAnimationFrame(draw);}}
  /** 敲中扫描件时再把该区域的原始三角面分成几簇。 */
  function breakNow(id:number,now:number):void{
    const part=work.parts.find(p=>p.id===id);if(!part)return;
    const original=solids.find(b=>b.island===id);if(!original)return;solids=solids.filter(b=>b!==original);
    for(const b of solids)b.exposed=true;
    const [x,y]=renderer.screen(part.tip,camera);fx.burst(x,y,.77,reduced.matches);heat=Math.max(heat,.55);
    const chunks:Body[]=[];
    if(work.scan&&part.faces&&part.faces.length>10){
      const scan=work.scan,sorted=[...part.faces].sort((a,b)=>scan.centers[a*3]+scan.centers[a*3+1]*.75-scan.centers[b*3]-scan.centers[b*3+1]*.75);
      for(let i=0;i<3;i++){
        const faces=sorted.slice(Math.floor(i*sorted.length/3),Math.floor((i+1)*sorted.length/3));
        chunks.push(body({...part,geometry:cutGeometry(scan,faces),center:massCenter(scan,faces)}));
      }
    }else chunks.push(original);
    const random=randomSource(id*231+157);
    for(const b of chunks){
      b.state="flying";b.born=now;b.heat=1;b.velocity=[b.center[0]*1.9+(random()-.5)*1.5,1+random()*1.8,(random()-.2)*1.9];
      b.spin=[random()*5-2.5,random()*7-3.5,random()*5-2.5];flying.push(b);
    }
  }
  /** 将三维点换算成叠画层的像素。 */
  function pixel(v:Vec):[number,number]{const p=renderer.screen(v,camera);return [p[0]*layer.width,p[1]*layer.height];}
  /** 旋转后近处的石齿会重叠。将标记移到最近空位，再用引线连回真实锤点。 */
  function positionMarks():void{
    const placed:Array<[number,number]>=[],gap=stageWidth<600?36:30;
    const sx=layer.width/stageWidth,sy=layer.height/stageHeight;
    for(const [i,m] of markers.entries()){
      const b=buttons.children[i] as HTMLElement;if(!b)continue;
      const p=renderer.screen(m.at,camera),ax=p[0]*stageWidth,ay=p[1]*stageHeight;
      let x=ax,y=ay,found=false;
      for(let ring=0;ring<=3&&!found;ring++){
        const steps=ring===0?1:12;
        for(let j=0;j<steps;j++){
          const angle=j*Math.PI*2/steps+Math.atan2(ay-stageHeight/2,ax-stageWidth/2);
          x=Math.max(gap/2,Math.min(stageWidth-gap/2,ax+ring*gap*Math.cos(angle)));
          y=Math.max(gap/2,Math.min(stageHeight-gap/2,ay+ring*gap*Math.sin(angle)));
          if(placed.every(([u,v])=>Math.hypot(x-u,y-v)>=gap-.1)){found=true;break;}
        }
      }
      placed.push([x,y]);b.style.left=x+"px";b.style.top=y+"px";
      if(Math.hypot(ax-x,ay-y)>4){
        ctx.strokeStyle="#f2d9b1ce";ctx.lineWidth=1.4;ctx.beginPath();ctx.moveTo(ax*sx,ay*sy);ctx.lineTo(x*sx,y*sy);ctx.stroke();
        ctx.fillStyle="#f2d9b1";ctx.beginPath();ctx.arc(ax*sx,ay*sy,2*sx,0,Math.PI*2);ctx.fill();
      }
    }
  }
  /** 跟踪锤击与回声衰减，实时投影灯位和可操作标记。 */
  function draw(now:number):void{
    frame=0;if(hidden||!work)return;const dt=Math.min(.065,(now-last)/1000);last=now;
    for(let i=delayed.length-1;i>=0;i--)if(now>=delayed[i].at){breakNow(delayed[i].id,now);delayed.splice(i,1);}
    for(const b of flying){for(let i=0;i<3;i++){b.off[i]+=b.velocity[i]*dt;b.angle[i]+=b.spin[i]*dt;}b.velocity[1]-=dt*5.8;b.heat=Math.max(0,1-(now-b.born)/120);}
    flying=flying.filter(b=>now-b.born<(reduced.matches?340:1050));heat*=Math.exp(-dt*13);
    camera.shakeX=reduced.matches?0:Math.sin(now*.09)*heat*4;camera.shakeY=reduced.matches?0:Math.cos(now*.11)*heat*3;
    renderer.draw([...solids,...flying],camera,selected);fx.draw(dt);
    ctx.clearRect(0,0,layer.width,layer.height);
    for(const [a,b,blocked] of wires){ctx.beginPath();ctx.moveTo(...pixel(a));ctx.lineTo(...pixel(b));ctx.setLineDash(blocked?[3,7]:[]);ctx.strokeStyle=blocked?"#98d5ed":"#e1a350cf";ctx.lineWidth=1.6;ctx.stroke();}
    ctx.setLineDash([]);rings=rings.filter(r=>now-r.born<1050);
    for(const r of rings){const t=(now-r.born)/1000,[x,y]=pixel(r.at);ctx.globalAlpha=Math.max(0,1-t);
      for(let i=0;i<4-r.distance;i++){const rad=3+t*(42-r.distance*6)+i*6;ctx.beginPath();ctx.arc(x,y,rad,0,Math.PI*2);ctx.strokeStyle="#a9e4d8";ctx.lineWidth=1.8;ctx.stroke();}
    }ctx.globalAlpha=1;
    if(lamp!==null){
      const a=lamp*Math.PI/180,xx=layer.width*(.50+.40*Math.sin(camera.yaw-a)),yy=layer.height*.055;
      ctx.strokeStyle="#f1cc703d";ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(xx,yy);ctx.lineTo(layer.width*.5,layer.height*.52);ctx.stroke();
      ctx.fillStyle="#f9d792";ctx.beginPath();ctx.arc(xx,yy,5,0,Math.PI*2);ctx.fill();
    }
    positionMarks();
    if(flying.length||delayed.length||rings.length||fx.active()||heat>.009)frame=requestAnimationFrame(draw);
  }
  /** 在模式切换和缩放后重设显示分辨率。 */
  function resize():void{
    if(hidden)return;renderer.resize();fx.resize();const d=Math.min(1.5,devicePixelRatio);
    stageWidth=Math.max(1,host.clientWidth);stageHeight=Math.max(1,host.clientHeight);
    layer.width=Math.round(stageWidth*d);layer.height=Math.round(stageHeight*d);wake();
  }
  /** 从当前会话恢复完整石料、剩余石片或已揭开的内像。 */
  function load(value:Workpiece,gone:readonly number[],resetCamera=true):void{
    work=value;hidden=false;uid=1;delayed.length=0;flying=[];rings=[];fx.clear();heat=0;
    solids=work.parts.filter(p=>!gone.includes(p.id)).map(p=>({...body(p),exposed:!work.scan||gone.length>0}));
    if(resetCamera){camera.yaw=work.yaw;camera.pitch=work.pitch;}
    selected=new Set();wires=[];lamp=null;renderer.setMatrix("bayer8");resize();
  }
  /** 读回声时持续画圈，削版时只喷出薄屑。 */
  function tap(id:number,distance?:number):void{
    const p=work.parts[id];if(!p)return;
    if(distance!==undefined)rings.push({at:p.tip,born:performance.now(),distance});
    else{const pt=renderer.screen(p.tip,camera);fx.burst(pt[0],pt[1],.60,reduced.matches);}
    wake();
  }
  /** 刷新浮雕的实际网格而不清掉本次飞屑。 */
  function recut(next:Workpiece):void{work=next;solids=work.parts.map(body);wake();}
  /** 将石片按传播次序弹开。 */
  function fracture(waves:number[][]):void{
    const now=performance.now();waves.forEach((row,i)=>row.forEach(id=>delayed.push({id,at:now+i*(reduced.matches?35:115)})));wake();
  }
  /** 裸露外壳内按比例缩小的小像；敲错时可看到内像缺损的一侧。 */
  function reveal(damaged:boolean):void{
    for(const p of work.parts){
      if(damaged&&[1,4].includes(p.id))continue;
      const scale=.49,geometry={...p.geometry,positions:Float32Array.from(p.geometry.positions,n=>n*scale)};
      solids.push(body({...p,id:20+p.id,center:p.center.map(n=>n*scale) as Vec,geometry}));
    }wake();
  }
  /** 所有三维标注均可通过触屏、键盘或鼠标直接操作。 */
  function labels(items:Marker[],lines:Array<[Vec,Vec,boolean]>=[],angle:number|null=null,ink=false):void{
    const focused=(document.activeElement as HTMLElement|null)?.dataset.wsMark;
    markers=items;wires=lines;lamp=angle;renderer.setSurface(angle,ink);buttons.replaceChildren();
    for(const m of items){
      const b=document.createElement("button");b.type="button";b.textContent=m.text;b.setAttribute("aria-label",m.label);b.title=m.label;
      b.dataset.wsMark=String(m.id);if(m.selected)b.classList.add("chosen");b.onclick=()=>mark(m.id);buttons.append(b);
    }
    if(focused!==undefined)(buttons.querySelector('[data-ws-mark="'+focused+'"]') as HTMLElement|null)?.focus({preventScroll:true});
    wake();
  }
  let drag:{id:number;startX:number;startY:number;x:number;y:number;moved:boolean}|null=null;
  host.addEventListener("pointerdown",e=>{
    if((e.target as HTMLElement).closest("button")||!e.isPrimary||e.button!==0)return;
    drag={id:e.pointerId,startX:e.clientX,startY:e.clientY,x:e.clientX,y:e.clientY,moved:false};host.setPointerCapture(e.pointerId);
  });
  host.addEventListener("pointermove",e=>{if(!drag||drag.id!==e.pointerId)return;
    if(Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)>5)drag.moved=true;
    if(drag.moved){camera.yaw+=(e.clientX-drag.x)*.010;camera.pitch=Math.max(-.8,Math.min(.8,camera.pitch+(e.clientY-drag.y)*.007));wake();}
    drag.x=e.clientX;drag.y=e.clientY;
  });
  host.addEventListener("pointerup",e=>{if(!drag||drag.id!==e.pointerId)return;const moved=drag.moved;drag=null;
    if(moved)return;const b=host.getBoundingClientRect(),picked=renderer.pick((e.clientX-b.left)/b.width,(e.clientY-b.top)/b.height,solids,camera);if(picked)hit(picked.body.island);
  });
  host.addEventListener("pointercancel",()=>{drag=null;});
  host.addEventListener("keydown",e=>{if(e.target!==host||!["ArrowLeft","ArrowRight"].includes(e.key))return;e.preventDefault();camera.yaw+=e.key==="ArrowLeft"?-.16:.16;wake();});
  new ResizeObserver(resize).observe(host);
  return {load,recut,fracture,reveal,labels,tap,highlight:(ids:number[])=>{selected=new Set(ids);wake();},home:()=>{camera.yaw=work.yaw;camera.pitch=work.pitch;wake();},hide:()=>{hidden=true;drag=null;if(frame)cancelAnimationFrame(frame);frame=0;}};
}
