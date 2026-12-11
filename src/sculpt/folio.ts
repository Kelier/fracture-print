import { PLATE_SIZE } from "./plate";
import { MODES, INK_STOCK, TARGET_LAMP, inkPrint, type Mode } from "../workshop/rules";
import { projectPieces, solidPrint, stampShape, workpiece, type Workpiece } from "../workshop/pieces";
import { BIRD_PLAN, birdPrint } from "../workshop/paper";

export type BenchMode = "classic" | Mode;
const NOTES:Record<BenchMode,string>={
  classic:"沿橙色网点落锤，把石像刻成纸上的轮廓。",pins:"先封金缝，再用一锤卸下王冠。",
  stamp:"借两片冠石，拓成飞鸟的双翼。",shadow:"转动灯，把折石的影子修成钥匙。",
  echo:"循着回声，找出藏在石壳里的小像。",ink:"在同一块版上，刻出浅墨的月与深墨的云。"
};
const LETTERPRESS="#343943";
const VERMILION="#ab513c";
/** 用实际关卡的墨版制作样册原版，留出第二色的套印区域。 */
function createPrint(mode:BenchMode,stone:Workpiece):HTMLCanvasElement{
  let first:Uint8Array,second:Uint8Array;
  if(mode==="ink"){
    first=inkPrint(INK_STOCK,100);second=inkPrint(INK_STOCK,0);
  }else if(mode==="stamp"){
    const plate=projectPieces(workpiece("stamp",[]));
    const shapes=Array.from({length:2},(_,id)=>stampShape(plate,id));
    first=birdPrint(shapes,BIRD_PLAN);second=birdPrint(shapes,[]);
  }else{
    const object=mode==="echo"?workpiece("echo",[]):mode==="shadow"?workpiece("shadow",[]):stone;
    const plate=mode==="shadow"?projectPieces(object,TARGET_LAMP*Math.PI/180,0):projectPieces(object);
    first=solidPrint(plate,mode==="shadow"?[0,1,2]:[],mode!=="shadow");
    second=new Uint8Array(first.length);
    for(let k=0;k<first.length;k++){
      const x=k%PLATE_SIZE,y=Math.floor(k/PLATE_SIZE);
      if(mode==="pins"&&plate.owners[k].length&&plate.owners[k].every(n=>n<4))second[k]=first[k];
      if(mode==="echo"&&Math.abs(Math.hypot(x-49,y-51)%10-1)<1.8)second[k]=first[k];
      if(mode==="shadow"&&x>75)second[k]=first[k];
    }
  }
  const sheet=document.createElement("canvas");sheet.width=sheet.height=PLATE_SIZE;
  const ctx=sheet.getContext("2d")!;
  for(let y=0;y<PLATE_SIZE;y++)for(let x=0;x<PLATE_SIZE;x++){
    const k=y*PLATE_SIZE+x;if(!first[k])continue;
    ctx.fillStyle=second[k]?VERMILION:LETTERPRESS;ctx.fillRect(x,y,1,1);
  }
  return sheet;
}
/** 装订六个展台的活页，保留原生对话框的焦点约束和返回路径。 */
export function bindBenchControls(select:(mode:BenchMode)=>void){
  /** 读出相应装订部件，缺少节点时在装配阶段报错。 */
  function part<T extends HTMLElement=HTMLElement>(id:string):T{return document.getElementById(id) as T;}
  const folio=part<HTMLDialogElement>("folio"),drawer=part<HTMLDialogElement>("drawer"),modal=part<HTMLDialogElement>("modal");
  const keys=Array.from(folio.querySelectorAll<HTMLButtonElement>("[data-mode]"));
  const prints=new Map<BenchMode,HTMLCanvasElement>();
  const rack=part("chisel-rack"),handle=part<HTMLButtonElement>("rack-handle"),picker=part("tool-picker");
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  let current:BenchMode="classic",preview:BenchMode|undefined;
  let dwell:ReturnType<typeof setTimeout>|undefined,arrival:ReturnType<typeof setTimeout>|undefined,hoverRaised=false;
  /** 翻到相应版画，动效只在两页不同的情况下触发一次。 */
  function previewPrint(mode:BenchMode):void{
    if(!prints.size){
      const stock=workpiece("pins",[]);
      for(const key of keys){
        const item=key.dataset.mode as BenchMode,print=createPrint(item,stock);prints.set(item,print);
        const thumb=document.createElement("canvas");thumb.width=thumb.height=PLATE_SIZE;thumb.setAttribute("aria-hidden","true");
        thumb.getContext("2d")!.drawImage(print,0,0);key.prepend(thumb);
      }
    }
    if(preview===mode)return;
    preview=mode;
    const canvas=part<HTMLCanvasElement>("folio-print"),ctx=canvas.getContext("2d")!;
    ctx.clearRect(0,0,canvas.width,canvas.height);ctx.imageSmoothingEnabled=false;
    ctx.drawImage(prints.get(mode)!,18,8,224,224);
    ctx.strokeStyle="#97846b";ctx.lineWidth=1;
    for(const [x,y,dx,dy] of [[8,8,1,1],[252,8,-1,1],[8,232,1,-1],[252,232,-1,-1]]){
      ctx.beginPath();ctx.moveTo(x+7*dx,y);ctx.lineTo(x,y);ctx.lineTo(x,y+7*dy);ctx.stroke();
    }
    part("folio-preview-name").textContent=mode==="classic"?"轮廓雕刻":MODES[mode].name;
    part("folio-preview-note").textContent=NOTES[mode];
    if(!reduced.matches&&folio.open){canvas.getAnimations().forEach(a=>a.cancel());canvas.animate([{opacity:.28,transform:"translateX(6px)"},{opacity:1,transform:"none"}],{duration:210});}
  }
  /** 显示或收回凿具；状态决定焦点能否进入凿架。 */
  function openRack(open:boolean,focus=false):void{
    clearTimeout(dwell);if(!open)hoverRaised=false;
    rack.hidden=!open;handle.setAttribute("aria-expanded",String(open));
    if(open&&focus)rack.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
  }
  /** 开册后焦点落在当前玩法，键盘可上下翻阅。 */
  function openFolio():void{
    openRack(false);previewPrint(current);folio.showModal();
    keys.find(b=>b.dataset.mode===current)?.focus({preventScroll:true});
  }
  /** 更新入口文字、抽屉内的用具，以及该展台的换景动作。 */
  function enter(mode:BenchMode):void{
    current=mode;openRack(false);
    const name=mode==="classic"?"轮廓雕刻":MODES[mode].name;
    part("head-mode").textContent=name;part("retry").hidden=mode!=="classic";
    part("ws-retry").hidden=part("ws-home").hidden=mode==="classic";
    part<HTMLDetailsElement>("proof-fold").open=false;
    keys.forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.mode===mode)));
    const main=part(mode==="classic"?"classic-main":"workshop");
    clearTimeout(arrival);part("workshop").classList.remove("arriving");
    if(!reduced.matches&&mode!=="classic"){
      main.classList.add("arriving");arrival=setTimeout(()=>main.classList.remove("arriving"),1650);
    }
    if(!reduced.matches)main.animate([{opacity:.54,transform:"translateY(5px)"},{opacity:1,transform:"none"}],{duration:320,easing:"cubic-bezier(.2,.8,.2,1)"});
  }
  const closing=new WeakMap<HTMLDialogElement,Animation>();
  /** 主动收起样册和抽屉时反向收笔。提交玩法立即交给新展台，键盘焦点由原生对话框恢复。 */
  async function dismiss(dialog:HTMLDialogElement):Promise<void>{
    if(!dialog.open||closing.has(dialog))return;
    if(reduced.matches){dialog.close();return;}
    const end=dialog===drawer?"translateY(-10px)":"perspective(850px) translateY(6px) rotateX(5deg)";
    const animation=dialog.animate([{opacity:1,transform:"none"},{opacity:0,transform:end}],{duration:145,easing:"ease-in"});
    closing.set(dialog,animation);
    try{await animation.finished;if(dialog.open&&closing.get(dialog)===animation)dialog.close();}
    catch{/* 若已经转入其他展台，本次收页自然结束。 */}
    finally{if(closing.get(dialog)===animation)closing.delete(dialog);}
  }
  for(const dialog of [folio,drawer]){
    dialog.addEventListener("cancel",e=>{e.preventDefault();void dismiss(dialog);});
    dialog.addEventListener("close",()=>{closing.get(dialog)?.cancel();closing.delete(dialog);});
  }
  part("open-folio").onclick=openFolio;part("close-folio").onclick=()=>void dismiss(folio);
  part("open-drawer").onclick=()=>{openRack(false);if(!drawer.open)drawer.showModal();};part("close-drawer").onclick=()=>void dismiss(drawer);
  for(const dialog of [folio,drawer,modal])dialog.addEventListener("click",e=>{
    if(e.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom)return;
    if(dialog===modal&&part("close").hidden)return;
    if(dialog===modal)dialog.close();else void dismiss(dialog);
  });
  // 在打开第二份纸张前先把抽屉推回，原生对话框会把焦点还给把手。
  drawer.addEventListener("click",e=>{
    const b=(e.target as Element).closest("button");
    if(b&&b.id!=="sound"&&b.id!=="close-drawer")drawer.close();
  },true);
  keys.forEach((button,i)=>{
    const mode=button.dataset.mode as BenchMode;
    button.onpointerenter=e=>{if(e.pointerType==="mouse")previewPrint(mode);};
    button.onfocus=()=>previewPrint(mode);
    button.onclick=()=>{folio.close();if(current!==mode)select(mode);};
    button.onkeydown=e=>{
      if(!["ArrowDown","ArrowUp","Home","End"].includes(e.key))return;e.preventDefault();
      const j=e.key==="Home"?0:e.key==="End"?keys.length-1:(i+(e.key==="ArrowDown"?1:-1)+keys.length)%keys.length;
      keys[j].focus();
    };
  });
  // 鼠标停在凿柄上可提前露出两把备用凿；触屏和键盘始终可以直接打开。
  picker.addEventListener("pointerenter",e=>{
    if(e.pointerType==="mouse"&&rack.hidden)dwell=setTimeout(()=>{hoverRaised=true;openRack(true);},300);
  });
  picker.addEventListener("pointerleave",()=>{
    clearTimeout(dwell);if(hoverRaised&&!rack.contains(document.activeElement))openRack(false);
  });
  handle.onclick=()=>{if(hoverRaised){hoverRaised=false;return;}openRack(rack.hidden);};
  const drawerHandle=part("open-drawer");
  let pull:{id:number;y:number;opened:boolean}|undefined;
  drawerHandle.addEventListener("pointerdown",e=>{
    if(!e.isPrimary||e.button!==0)return;pull={id:e.pointerId,y:e.clientY,opened:false};drawerHandle.setPointerCapture(e.pointerId);
  });
  drawerHandle.addEventListener("pointermove",e=>{
    if(pull?.id!==e.pointerId||pull.opened)return;
    const dy=Math.max(0,e.clientY-pull.y);
    if(!reduced.matches)drawerHandle.style.setProperty("--pull",Math.min(dy/4,8)+"px");
    if(dy>=30){pull.opened=true;openRack(false);drawer.showModal();}
  });
  /** 抽屉在拖动或点按结束后收回把手，不额外切换页面状态。 */
  function releasePull():void{pull=undefined;drawerHandle.style.removeProperty("--pull");}
  drawerHandle.addEventListener("pointerup",releasePull);
  drawerHandle.addEventListener("pointercancel",releasePull);
  handle.onkeydown=e=>{if(e.key==="ArrowUp"||e.key==="ArrowDown"){e.preventDefault();openRack(true,true);}};
  picker.addEventListener("keydown",e=>{if(e.key==="Escape"){openRack(false);handle.focus();}});
  picker.addEventListener("focusout",e=>{if(e.relatedTarget instanceof Node&&!picker.contains(e.relatedTarget))openRack(false);});
  const fold=part<HTMLDetailsElement>("proof-fold");
  fold.addEventListener("keydown",e=>{if(e.key==="Escape"&&fold.open){fold.open=false;fold.querySelector("summary")?.focus();}});
  document.addEventListener("pointerdown",e=>{
    if(!picker.contains(e.target as Node))openRack(false);
    if(fold.open&&!fold.contains(e.target as Node))fold.open=false;
  });
  rack.addEventListener("click",e=>{if((e.target as Element).closest("button")){openRack(false);handle.focus({preventScroll:true});}});
  return {openFolio,enter};
}
