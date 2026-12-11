import nefertiti from "./models/nefertiti";
import lincoln from "./models/lincoln";
import { decodeScan, makeLayout, randomSource, splinters, type Vec, type ModelKey, type Layout, type Scan } from "./fracture";
import { createRenderer, type Body, type Camera } from "./render";
import { createEffects } from "./effects";
import { playHit, playFracture, setSound, unlockSound } from "../audio";

import { EDITIONS } from "./editions";
import { makePlate, imprint, comparePrints, bestPossible, cutWaves, PLATE_SPAN, type Tool, type Plate, type Match } from "./plate";
import { drawPrint } from "./prints";

import { MODES, type Mode } from "../workshop/rules";
import { createWorkshop } from "../workshop/game";
import { bindBenchControls } from "./folio";

type ActiveMode="classic"|Mode;
let activeMode:ActiveMode="classic";
let atelier:ReturnType<typeof createWorkshop>|undefined;
const benchUi=bindBenchControls(switchMode);

const MODELS = {
  nefertiti:{name:"娜芙蒂蒂",latin:"Nefertiti",type:"古埃及王后胸像",yaw:-.60,source:nefertiti},
  lincoln:{name:"亚伯拉罕·林肯",latin:"Abraham Lincoln",type:"1865 年生前面模",yaw:-.34,source:lincoln}
} as const;
/** 取得模板节点，对错误的页面绑定尽早报错。 */
function el<T extends HTMLElement=HTMLElement>(id:string):T {const value=document.getElementById(id);if(!value)throw Error("缺少界面 "+id);return value as T;}
interface RecordBook{sound:boolean;level:number;best:number[]}
const RECORD_KEY="fracture-print-editions-1";
/** 只保存关卡、音效和个人分数，关闭存储也可以正常游玩。 */
function readBook():RecordBook {
  try{const raw=JSON.parse(localStorage.getItem(RECORD_KEY)||"{}");return {sound:raw.sound!==false,level:Number.isInteger(raw.level)?Math.max(0,Math.min(EDITIONS.length-1,raw.level)):0,best:Array.isArray(raw.best)?raw.best:[]};}catch{return {sound:true,level:0,best:[]};}
}
const book=readBook();
/** 在当前浏览器写入本地游戏记录。 */
function saveBook():void{try{localStorage.setItem(RECORD_KEY,JSON.stringify(book));}catch{/* 隐私模式允许无保存运行。 */}}
const stage=el("stage"),modal=el<HTMLDialogElement>("modal");
const renderer=createRenderer(stage),effects=createEffects(el<HTMLCanvasElement>("effects"));
const reduce=matchMedia("(prefers-reduced-motion: reduce)");
const scans=new Map<ModelKey,Scan>();
const camera:Camera={yaw:0,pitch:.025,shakeX:0,shakeY:0,zoom:1};
let level=book.level,model:ModelKey=level%2===0?"nefertiti":"lincoln",layout:Layout,seed=0,grain:Tool=0;
let alive=new Set<number>(),bodies:Body[]=[],highlight=new Set<number>();
let moves=0,maxWave=0,uid=1,hitCount=0,finished=false;
let frame=0,lastTick=0,shake=0,zoomKick=0,labelUntil=0,concludeAt=0,closable=true;
let targetYaw=0,targetPitch=0;
const pending:{at:number;ids:number[];origin:Vec;index:number;primary:number}[]=[];
/** 更新屏幕触发后的独立渲染循环。 */
function wake():void{if(activeMode==="classic"&&!frame){lastTick=performance.now();frame=requestAnimationFrame(tick);}}
interface Sheet { plate:Plate; target:Uint8Array; current:Uint8Array; match:Match }
let sheets:Sheet[]=[],viewIndex=0,overprint=true;
const overlay=el<HTMLCanvasElement>("overlay");
const MATRIX_NAMES={bayer2:"BAYER 2×2",bayer4:"BAYER 4×4",bayer8:"BAYER 8×8","blue-noise":"BLUE NOISE"};
/** 双面关取低分，使两张印样都需要过线。 */
function percent():number{return Math.min(...sheets.map(sheet=>sheet.match.percent));}
/** 照着稳定裂面制作目标，每一道样张都能在本关落锤数内复刻。 */
function setupSheets():void{
  const edition=EDITIONS[level],retained=new Set(alive);
  for(const [id,tool] of edition.cuts)for(const row of cutWaves(layout,retained,id,tool))for(const piece of row)retained.delete(piece);
  sheets=edition.angles.map(yaw=>{
    const plate=makePlate(layout,yaw,edition.matrix),target=imprint(plate,retained),current=imprint(plate,alive);
    return {plate,target,current,match:comparePrints(current,target)};
  });
}
/** 比对每一张固定视角的当前投影。 */
function measure():void{
  for(const sheet of sheets){sheet.current=imprint(sheet.plate,alive);sheet.match=comparePrints(sheet.current,sheet.target);}
}
/** 只在相机与校样对正时套色，保留撞击后的相机震动。 */
function positionOverlay():void{
  if(!sheets.length)return;
  const plate=sheets[viewIndex].plate;
  const aligned=Math.abs(camera.yaw-plate.yaw)<.009 && Math.abs(camera.pitch-plate.pitch)<.009;
  overlay.hidden=!aligned || !overprint;
  const align=el("align");const caption=aligned?(overprint?"隐藏套版":"显示套版"):"回到印面";
  if(align.textContent!==caption)align.textContent=caption;
  align.setAttribute("aria-pressed",String(!overlay.hidden));
  if(overlay.hidden)return;
  const [x,y]=renderer.screen([0,0,0],camera);
  const rect=renderer.canvas,scale=Math.min(rect.height*.37,rect.width*.40)*camera.zoom*PLATE_SPAN;
  overlay.style.width=scale/rect.width*100+"%";overlay.style.height=scale/rect.height*100+"%";
  overlay.style.left=(x-scale/rect.width/2)*100+"%";overlay.style.top=(y-scale/rect.height/2)*100+"%";
}
/** 印出当前选择的版面，同时显示两种不可互相抵消的误差。 */
function showPlate():void{
  const sheet=sheets[viewIndex];
  drawPrint(el<HTMLCanvasElement>("target-print"),sheet.current,sheet.target,"target");
  drawPrint(el<HTMLCanvasElement>("actual-print"),sheet.current,sheet.target,"actual");
  drawPrint(overlay,sheet.current,sheet.target,"overlay");
  el("extra").textContent=String(sheet.match.extra);el("lost").textContent=String(sheet.match.lost);
  el("view").hidden=sheets.length===1;
  el("view").textContent=viewIndex===0?"看乙面":"看甲面";
  el("matrix").textContent=MATRIX_NAMES[EDITIONS[level].matrix]+(sheets.length>1?(viewIndex===0?" · 甲":" · 乙"):"");
  positionOverlay();
}
/** 将比赛目标、可用工具和当前吻合度显示在展台上。 */
function hud():void{
  const edition=EDITIONS[level];
  el("catalog").textContent=MODELS[model].name+" / "+MODELS[model].type;
  el("name").textContent=edition.title;el("latin").textContent=MODELS[model].latin;el("commission").textContent=edition.brief;
  el("level").textContent="第 0"+(level+1)+" / 08 关";el("models").setAttribute("aria-label","选关，当前第 "+(level+1)+" 关");el("moves").textContent=String(moves).padStart(2,"0");
  el("percent").textContent=String(percent());el("target").textContent="/ "+edition.goal+"%";
  el("score-track").setAttribute("aria-valuenow",String(percent()));
  el("score-track").setAttribute("aria-valuetext",percent()+"%，目标 "+edition.goal+"%");
  el("fill").style.transform="scaleX("+percent()/100+")";el("fill").parentElement?.style.setProperty("--goal",edition.goal+"%");
  el("views").textContent=sheets.length===2?"甲面 "+sheets[0].match.percent+"%  ·  乙面 "+sheets[1].match.percent+"%　两面均须达标":"";
  for(const [i,id] of ["across","along","fine"].entries())el(id).setAttribute("aria-pressed",String(grain===i));
  const toolId=["across","along","fine"][grain];
  el("held-tool").textContent=el(toolId).textContent;el("rack-handle").querySelector<HTMLElement>(".tool-image")!.dataset.tool=toolId;
  el("rack-handle").setAttribute("aria-label","换凿，当前"+el(toolId).textContent);
  el("sound").textContent=book.sound?"音效开":"音效关";el("sound").setAttribute("aria-pressed",String(book.sound));
  stage.dataset.model=model;stage.dataset.seed=String(seed);
}
/** 用原始雕像的曲面建立可独立运动的物体。 */
function body(id:number,mesh=layout.islands[id].geometry,center=layout.islands[id].center):Body {
  return {uid:uid++,island:id,mesh,center,off:[0,0,0],angle:[0,0,0],velocity:[0,0,0],spin:[0,0,0],state:"solid",delay:0,born:0,heat:0,exposed:true};
}
/** 关卡采用固定裂面，重试时可以据上次的误差调整落点。 */
function start(stageIndex:number):void {
  if(frame)cancelAnimationFrame(frame);frame=0;pending.length=0;effects.clear();concludeAt=0;labelUntil=0;el("burst-label").textContent="";
  clearProbe();stage.classList.remove("keyboard-aim");level=stageIndex;
  const edition=EDITIONS[level];model=edition.model;seed=edition.seed;
  let scan=scans.get(model);if(!scan){scan=decodeScan(MODELS[model].source);scans.set(model,scan);}
  layout=makeLayout(scan,seed,edition.pieces);alive=new Set(layout.islands.map(i=>i.id));uid=1;bodies=layout.islands.map(i=>body(i.id));
  moves=edition.moves;hitCount=0;maxWave=0;finished=false;grain=0;shake=0;zoomKick=0;highlight.clear();
  viewIndex=0;overprint=true;camera.yaw=targetYaw=edition.angles[0];camera.pitch=targetPitch=.025;camera.zoom=1;camera.shakeX=0;camera.shakeY=0;
  setupSheets();renderer.setMatrix(edition.matrix);renderer.seams(layout,alive,grain);hud();showPlate();
  el("status").textContent=sheets.length===1?"轻敲橙点。悬停或长按，先看裂纹。":"翻看甲、乙两面，再沿橙点落锤。";
  if(modal.open)modal.close();book.level=level;saveBook();renderer.draw(bodies,camera,highlight);
}
/** 据击点与块心的夹角决定飞行方向，二次切出的石片分别获得转矩。 */
function launch(b:Body,origin:Vec,now:number,force:number,random:()=>number):void {
  const center=b.center,dx=center[0]-origin[0],dy=center[1]-origin[1],dz=center[2]-origin[2],length=Math.hypot(dx,dy,dz)||1;
  const speed=(1.20+random()*1.28)*force*(reduce.matches?.38:1);
  b.velocity=[(dx/length*1.1+center[0]*.85+(random()-.5)*.95)*speed,(dy/length*.65+.65+random()*.9)*speed,(dz/length*.85+center[2]*.9+(random()-.4)*.8)*speed];
  b.spin=[(random()-.5)*8,(random()-.5)*10,(random()-.5)*9];b.state="flying";b.exposed=true;b.born=now;b.heat=1;
}
/** 回放一波真实曲面飞离和粉尘，第一块沿本次落点再次切开。 */
function fire(ids:number[],origin:Vec,index:number,primary:number,now:number):void {
  const random=randomSource((seed+hitCount*92821+primary*193+index*1931)>>>0);
  const sourcePoint=index===0?origin:layout.islands[ids[0]].center;
  const [sx,sy]=renderer.screen(sourcePoint,camera);
  effects.burst(sx,sy,index===0?1.15:Math.min(1.05,.58+ids.length*.07),reduce.matches);
  playFracture(index+1,ids.length);shake=Math.max(shake,index===0?1:.55);zoomKick=Math.max(zoomKick,index===0?1:.35);
  for(const id of ids){
    for(const neighbor of layout.islands[id].adjacent){const intact=bodies.find(o=>o.island===neighbor&&o.state==="solid");if(intact)intact.exposed=true;}
    const b=bodies.find(x=>x.island===id&&x.state==="solid");if(!b)continue;
    if(id===primary && index===0){bodies=bodies.filter(v=>v!==b);
      for(const piece of splinters(layout,id,origin,(seed^hitCount*16777619^id*647)>>>0)){const shard=body(id,piece.geometry,piece.center);launch(shard,origin,now,1.2,random);bodies.push(shard);}
    }else{launch(b,sourcePoint,now,1,random);}
  }
  if(index>0){el("burst-label").textContent=(index+1)+" 连裂";labelUntil=now+690;}
}
/** 接受一次敲击，已经飞出的石片可在空中继续击散，空白处不会消耗步数。 */
function strike(nx:number,ny:number):void {
  if(finished||modal.open)return;
  unlockSound();const now=performance.now(),contact=renderer.pick(nx,ny,bodies,camera);highlight.clear();
  if(!contact){effects.burst(nx,ny,.49,reduce.matches);playHit(1,false,1);el("status").textContent="落点在空处，本次不耗步。";wake();return;}
  const {body:hit,point}=contact;
  if(hit.state==="flying" || !alive.has(hit.island)){
    effects.burst(nx,ny,1,reduce.matches);playHit(2,false,6);
    if(hit.state==="flying")bodies=bodies.filter(b=>b!==hit);
    shake=.55;el("status").textContent="碎片再次迸开，本次不耗步。";wake();return;
  }
  const waves=cutWaves(layout,alive,hit.island,grain);
  if(!waves.length)return;
  const before=percent();hitCount++;moves--;let count=0;
  for(let index=0;index<waves.length;index++){
    const ids=waves[index];
    for(const id of ids){alive.delete(id);count++;}
    if(index===0)fire(ids,point,0,hit.island,now);
    else pending.push({at:now+index*(reduce.matches?38:112),ids,origin:point,index,primary:hit.island});
  }
  measure();showPlate();maxWave=Math.max(maxWave,waves.length);renderer.seams(layout,alive,grain);hud();
  if(!reduce.matches){el("score-track").animate([{opacity:.45},{opacity:1}],{duration:420});}
  if(waves.length===1){el("burst-label").textContent="碎裂 ×"+count;labelUntil=now+530;}
  el("status").textContent="敲落 "+count+" 块 · "+waves.length+" 波。吻合度 "+before+"% → "+percent()+"%。";
  if(percent()>=EDITIONS[level].goal||moves===0||sheets.some(s=>bestPossible(s.match)<EDITIONS[level].goal)){finished=true;concludeAt=now+(reduce.matches?380:1180);}
  wake();
}
/** 逐帧推进碎片运动，重力、地面反弹和短暂镜头后坐同时生效。 */
function tick(now:number):void {
  frame=0;const dt=Math.min(.085,Math.max(.001,(now-lastTick)/1000));lastTick=now;
  for(let i=pending.length-1;i>=0;i--){const w=pending[i];if(w.at<=now){pending.splice(i,1);fire(w.ids,w.origin,w.index,w.primary,now);}}
  const blend=1-Math.exp(-20*dt);camera.yaw+=(targetYaw-camera.yaw)*blend;camera.pitch+=(targetPitch-camera.pitch)*blend;
  shake*=Math.exp(-dt*12);zoomKick*=Math.exp(-dt*9);
  camera.shakeX=reduce.matches?0:Math.sin(now*.087)*shake*6;camera.shakeY=reduce.matches?0:Math.cos(now*.099)*shake*4;camera.zoom=1+(reduce.matches?0:zoomKick*.024);
  let airborne=false;
  for(const b of bodies){
    if(b.state!=="flying")continue;airborne=true;
    const age=now-b.born;b.heat=Math.max(0,1-age/160);
    if(age<23 && !reduce.matches)continue;
    for(let j=0;j<3;j++){b.off[j]+=b.velocity[j]*dt;b.angle[j]+=b.spin[j]*dt;}
    b.velocity[1]-=dt*5.1;
    if(b.center[1]+b.off[1]<-1.17){b.off[1]=-1.17-b.center[1];if(b.velocity[1]<0)b.velocity[1]*=-.25;b.velocity[0]*=.90;b.velocity[2]*=.90;b.spin[2]*=.81;}
  }
  bodies=bodies.filter(b=>b.state==="solid"||now-b.born<(reduce.matches?480:1480));
  renderer.draw(bodies,camera,highlight);positionOverlay();effects.draw(dt);
  if(labelUntil && now>labelUntil){el("burst-label").textContent="";labelUntil=0;}
  if(concludeAt && now>concludeAt){concludeAt=0;finish();}
  if(airborne||effects.active()||pending.length||shake>.006||Math.abs(camera.yaw-targetYaw)>.0002||Math.abs(camera.pitch-targetPitch)>.0002||labelUntil||concludeAt)frame=requestAnimationFrame(tick);
}
interface Action{label:string;run:()=>void}
/** 以原生对话框控制焦点，避免手册和结算时穿透点击展件。 */
function openModal(tag:string,title:string,lines:string[],actions:Action[],canClose=true):void{
  closable=canClose;el("close").hidden=!closable;el("mod-tag").textContent=tag;el("modal-title").textContent=title;
  const content=el("mod-content");content.replaceChildren();for(const line of lines){const p=document.createElement("p");p.textContent=line;content.append(p);}
  const buttons=el("mod-actions");buttons.classList.remove("edition-list");buttons.replaceChildren();for(const act of actions){const b=document.createElement("button");b.textContent=act.label;b.onclick=act.run;buttons.append(b);}
  if(!modal.open)modal.showModal();buttons.querySelector("button")?.focus();
}
/** 保存从当前角度看到的残像和实际得分。 */
function saveProof():void {
  renderer.draw(bodies.filter(b=>b.state==="solid"),camera,new Set());
  const c=document.createElement("canvas");c.width=960;c.height=1024;const ctx=c.getContext("2d")!;
  ctx.fillStyle="#1b1c26";ctx.fillRect(0,0,c.width,c.height);
  const source=renderer.canvas,r=Math.min(920/source.width,854/source.height);
  ctx.drawImage(source,(960-source.width*r)/2,45+(854-source.height*r)/2,source.width*r,source.height*r);
  ctx.fillStyle="#f2e5d0";ctx.font='48px "Songti SC",serif';ctx.fillText(MODELS[model].name,48,933);
  ctx.font="22px serif";ctx.fillStyle="#ccb79a";ctx.fillText("裂相 · 网点雕刻   /   "+EDITIONS[level].title+"   ·   吻合 "+percent()+"%",50,978);
  const a=document.createElement("a");a.download="裂相-"+EDITIONS[level].title+"-"+MODELS[model].name+"-"+percent()+".png";a.href=c.toDataURL("image/png");a.click();wake();
}
/** 先判达标，再判步数用尽，确保最后一击也能获胜。 */
function finish():void {
  const won=percent()>=EDITIONS[level].goal,last=level===EDITIONS.length-1;
  book.best[level]=Math.max(Number(book.best[level])||0,percent());if(won)book.level=last?level:level+1;saveBook();
  const actions:Action[]=[{label:"原版重试",run:()=>start(level)}];
  if(won){actions.unshift({label:last?"返回选关":"下一关",run:()=>last?models():start(level+1)});actions.push({label:"保存残像",run:saveProof});}
  else actions.push({label:"选关",run:models});
  const summary=sheets.map((sheet,i)=>(sheets.length===2?(i?"乙面 ":"甲面 "):"")+"吻合 "+sheet.match.percent+"%，待敲 "+sheet.match.extra+" 点，误敲 "+sheet.match.lost+" 点。");
  if(!won && moves>0)summary.push("即使清掉所有余墨，最多也只能吻合 "+Math.min(...sheets.map(s=>bestPossible(s.match)))+"%。");
  actions.push({label:"切换玩法",run:modeMenu});
  openModal("第 0"+(level+1)+" 关 · "+EDITIONS[level].title,won?(last?"终版套准":"轮廓套准"):(moves===0?"步数用尽":"轮廓已敲缺"),summary.concat("目标 "+EDITIONS[level].goal+"% · 本关最佳 "+book.best[level]+"%"),actions,false);
}
/** 在八张校样间切换，保留每关的个人最佳记录。 */
function models():void{
  openModal("裂相 · 网点雕刻","选一张目标纸样",["前五关从一个角度验收。第六关起，同一件雕像要印出甲、乙两张合格的纸样，最后一关两面都要达到 98%。"],EDITIONS.map((e,i)=>({label:"0"+(i+1)+"　"+e.title+"　"+e.goal+"%"+((book.best[i]||0)>=e.goal?" ✓":""),run:()=>start(i)})),!finished);
  const buttons=el("mod-actions");buttons.classList.add("edition-list");buttons.children[level]?.setAttribute("aria-current","true");
}
/** 免费换凿，切换时清除旧的落点预览。 */
function changeGrain(value:Tool):void{
  if(finished||value===grain)return;grain=value;clearProbe();renderer.seams(layout,alive,grain);hud();
  el("status").textContent=["横裂沿网版横向金缝传力。","纵裂接通另一组金缝。","点凿只取落点的一块，适合修边。"][grain];wake();
}
/** 显示这条金缝的实际波数和面积，桌面悬停与触屏长按都可试敲。 */
function inspectAt(nx:number,ny:number):void{
  const contact=renderer.pick(nx,ny,bodies,camera);
  const waves=contact?.body.state==="solid"&&alive.has(contact.body.island)?cutWaves(layout,alive,contact.body.island,grain):[];
  highlight=new Set(waves.flat());
  const amount=[...highlight].reduce((sum,id)=>sum+layout.islands[id].area,0);
  stage.dataset.preview=String(Math.round(amount/layout.totalArea*100));
  const note=el("probe");
  note.textContent=waves.length?"预计 "+highlight.size+" 块 · "+waves.length+" 波":"";
  note.style.left=(Math.min(.77,Math.max(.07,nx)) * 100)+"%";
  note.style.top=(Math.max(.08,ny-.08)*100)+"%";wake();
}
/** 去掉旧落点的提示，避免下一次点击沿用上一组裂面。 */
function clearProbe():void{el("probe").textContent="";stage.dataset.preview="0";highlight.clear();}
let holdTimer:ReturnType<typeof setTimeout>|undefined,held=false;
let pointer:number|null=null,startX=0,startY=0,lastX=0,lastY=0,dragged=false,lastHover=0;
/** 从指针坐标换算到展台归一化坐标。 */
function coordinates(event:PointerEvent):[number,number]{const r=stage.getBoundingClientRect();return [(event.clientX-r.left)/r.width,(event.clientY-r.top)/r.height];}
stage.addEventListener("pointerdown",e=>{if(!e.isPrimary||e.button!==0||modal.open||finished)return;stage.classList.remove("keyboard-aim");pointer=e.pointerId;startX=lastX=e.clientX;startY=lastY=e.clientY;dragged=false;stage.setPointerCapture(pointer);unlockSound();held=false;clearTimeout(holdTimer);if(e.pointerType!=="mouse"){const [x,y]=coordinates(e);holdTimer=setTimeout(()=>{if(!dragged){held=true;inspectAt(x,y);}},370);}});
stage.addEventListener("pointermove",e=>{
  if(!e.isPrimary||finished||modal.open)return;
  if(pointer===e.pointerId){if(Math.hypot(e.clientX-startX,e.clientY-startY)>5)dragged=true;
    if(dragged){clearTimeout(holdTimer);clearProbe();targetYaw+=(e.clientX-lastX)*.009;targetPitch=Math.max(-.72,Math.min(.72,targetPitch+(e.clientY-lastY)*.006));highlight.clear();wake();}lastX=e.clientX;lastY=e.clientY;
  }else if(e.pointerType==="mouse" && performance.now()-lastHover>70){lastHover=performance.now();inspectAt(...coordinates(e));}
});
stage.addEventListener("pointerup",e=>{if(e.pointerId!==pointer)return;pointer=null;clearTimeout(holdTimer);stage.releasePointerCapture(e.pointerId);if(!dragged&&!held){clearProbe();strike(...coordinates(e));}});
stage.addEventListener("pointercancel",()=>{pointer=null;clearTimeout(holdTimer);});stage.addEventListener("pointerleave",()=>{if(!held)clearProbe();wake();});
let aimX=.5,aimY=.5;
stage.addEventListener("keydown",e=>{
  if(finished||modal.open||!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"," ","Enter"].includes(e.key))return;
  e.preventDefault();stage.classList.add("keyboard-aim");
  const dx=Number(e.key==="ArrowRight")-Number(e.key==="ArrowLeft"),dy=Number(e.key==="ArrowDown")-Number(e.key==="ArrowUp");
  if(e.shiftKey){targetYaw+=dx*.17;targetPitch=Math.max(-.72,Math.min(.72,targetPitch+dy*.12));}
  else if(dx||dy){aimX=Math.min(.98,Math.max(.02,aimX+dx*.025));aimY=Math.min(.98,Math.max(.02,aimY+dy*.025));inspectAt(aimX,aimY);}
  else if(!e.repeat)strike(aimX,aimY);
  el("reticle").style.left=aimX*100+"%";el("reticle").style.top=aimY*100+"%";wake();
});
el("align").onclick=()=>{
  const plate=sheets[viewIndex].plate;
  if(Math.abs(camera.yaw-plate.yaw)>.009||Math.abs(camera.pitch-plate.pitch)>.009){targetYaw=plate.yaw;targetPitch=plate.pitch;overprint=true;}
  else overprint=!overprint;
  clearProbe();positionOverlay();wake();
};
el("view").onclick=()=>{viewIndex=1-viewIndex;const p=sheets[viewIndex].plate;camera.yaw=targetYaw=p.yaw;camera.pitch=targetPitch=p.pitch;clearProbe();showPlate();wake();};
el("models").onclick=models;el("sound").onclick=()=>{book.sound=!book.sound;setSound(book.sound);saveBook();hud();if(book.sound){unlockSound();playHit(1,false,2);}};
const classicGuide=()=>openModal("裂相 · 网点雕刻","怎样刻出纸上的轮廓",[
  "左图是目标，右图是雕像此刻的实印。橙点还有石料要削，蓝点是已经敲过头的地方。每次落锤用一步，敲掉的石块本局无法补回。",
  "横裂和纵裂沿不同的金缝传开。大片橙点可以一锤连碎，贴近要保留的边线时，换点凿只取一块。悬停或长按可预览裂纹。",
  "吻合度按网点计算。两张纸上重合的墨点越多，得分越高。多留的石和误削的缺口都会拉低分数。最后三关要让甲、乙两面同时过线。",
  "拖动可以看背面，点「回到印面」可对齐原角度。键盘方向键移动落点，回车或空格落锤，Shift 加方向键旋转雕像。"
],[{label:"回到展台",run:()=>modal.close()}]);
el("credits").onclick=()=>{openModal("模型与引擎","雕像从哪里来",[],[{label:"回到展台",run:()=>modal.close()}]);el("mod-content").innerHTML='<p>娜芙蒂蒂采用 Nora Al-Badri 与 Jan Nikolai Nelles 的 The Other Nefertiti 模型。本作简化、定向、量化并切分网格，派生模型同样使用 CC BY-SA 4.0。 <a href="https://alloversky.com/puzzlepieces/the-other-nefertiti" target="_blank" rel="noreferrer">作品</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">许可</a></p><p>林肯采用史密森学会国家肖像馆的 1865 年生前面模，经 Mint 的 CC0 模型简化制作。 <a href="https://3d.si.edu/object/3d/c02c239d-5ebf-4a7a-a368-e2288bbf4b31" target="_blank" rel="noreferrer">馆藏</a> · <a href="https://mint.gg/free-3d-models/abraham-lincoln-1865-life-mask" target="_blank" rel="noreferrer">文件</a></p><p>石面的点阵、校样和吻合度采用 dithercn 的 Bayer 或蓝噪阈值表。金缝传力使用 Bayer 连接相邻碎片。 <a href="https://dithercn.dev/docs/engine/dither-engine" target="_blank" rel="noreferrer">引擎</a></p>';};
el("across").onclick=()=>changeGrain(0);el("along").onclick=()=>changeGrain(1);
el("fine").onclick=()=>changeGrain(2);
el("retry").onclick=()=>openModal("当前校样","重印这一关",["恢复相同的裂面与目标，重新分配每一锤。"],[{label:"原版重试",run:()=>start(level)},{label:"继续雕刻",run:()=>modal.close()}]);
/** 切换展台，暂停离开的动画，保留当前题面与上一锤的结果。 */
function switchMode(next:ActiveMode):void{
  if(modal.open)modal.close();if(next===activeMode)return;
  if(activeMode==="classic"){
    if(frame)cancelAnimationFrame(frame);frame=0;clearTimeout(holdTimer);pointer=null;clearProbe();
  }else atelier?.hide();
  document.title=next==="classic"?"裂相 · 网点雕刻":MODES[next].name+" · 裂相";
  activeMode=next;el("classic-main").hidden=next!=="classic";el("workshop").hidden=next==="classic";el("models").hidden=next!=="classic";
  benchUi.enter(next);
  if(next==="classic"){
    renderer.resize();effects.resize();wake();if(finished&&!concludeAt)finish();
  }else{
    atelier??=createWorkshop();atelier.show(next);
  }
  const hash=next==="classic"?"#classic":"#"+next;
  if(location.hash!==hash){try{history.replaceState(null,"",hash);}catch{/* 本地文件也可通过按钮切换。 */}}
}
/** 原玩法结算时也能越过对话框，直接换到另一种玩法。 */
function modeMenu():void{
  benchUi.openFolio();
}
/** 按链接指定的模式开局，无效的书签回到轮廓雕刻。 */
function linkedMode():ActiveMode{
  const id=location.hash.slice(1);return Object.prototype.hasOwnProperty.call(MODES,id)?id as Mode:"classic";
}

window.addEventListener("hashchange",()=>switchMode(linkedMode()));
el("help").onclick=()=>{
  if(activeMode==="classic"){classicGuide();return;}
  openModal("裂相 · "+MODES[activeMode].name,MODES[activeMode].title,atelier!.guide(activeMode),[{label:"回到展台",run:()=>modal.close()}]);
};
el("ws-retry").onclick=()=>openModal("当前展台","重新开题",["重置这道题的石件和操作记录。"],[{label:"重新开始",run:()=>{modal.close();atelier?.reset();}},{label:"继续",run:()=>modal.close()}]);

el("close").onclick=()=>modal.close();modal.addEventListener("cancel",e=>{if(!closable)e.preventDefault();});
new ResizeObserver(()=>{renderer.resize();effects.resize();if(layout)wake();}).observe(stage);
effects.resize();setSound(book.sound);start(level);switchMode(linkedMode());
