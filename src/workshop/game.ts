import {playEcho,playFracture,unlockSound} from "../audio";
import {comparePrints,PLATE_SIZE,type Plate} from "../sculpt/plate";
import {drawPrint} from "../sculpt/prints";
import type {Vec} from "../sculpt/fracture";
import {createBench,type Marker} from "./stage";
import {projectPieces,relief,solidPrint,stampShape,workpiece,type Workpiece} from "./pieces";
import {BIRD_PLAN,birdPrint,crackMap,echoMap,graphHit,registerPoint,registration,type StampShape} from "./paper";
import {MODES,SEAMS,TARGET_LAMP,INK_STOCK,newSession,echoDistance,inkPrint,inkScores,pinResult,propagate,type Session,type Mode} from "./rules";

interface Exhibit {state:Session;work:Workpiece;plates:Map<number,Plate>;shapes:StampShape[];bird:Uint8Array;stoneTarget:Uint8Array}
interface Control {label:string;click:()=>void;pressed?:boolean;primary?:boolean;disabled?:boolean}
/** 取得当前页面中唯一的工坊控件。 */
function el<T extends HTMLElement=HTMLElement>(id:string):T{return document.getElementById(id) as T;}
/** 载入独立题面。各题的石料、墨版和检测数据在切换时保留。 */
function prepare(mode:Mode):Exhibit{
  const state=newSession(mode),work=workpiece(mode,state.cuts);
  const exhibit:Exhibit={state,work,plates:new Map(),shapes:[],bird:new Uint8Array(),stoneTarget:new Uint8Array()};
  if(mode==="stamp"){
    const plate=projectPieces(work);exhibit.plates.set(0,plate);
    exhibit.shapes=work.parts.map(p=>stampShape(plate,p.id));exhibit.stoneTarget=solidPrint(plate,[0,1],true);exhibit.bird=birdPrint(exhibit.shapes,BIRD_PLAN);
  }
  if(mode==="shadow"){
    const target=projectPieces(work,TARGET_LAMP*Math.PI/180,0);exhibit.plates.set(TARGET_LAMP,target);exhibit.stoneTarget=solidPrint(target,[0,1,2]);
  }
  return exhibit;
}
const GUIDES:Record<Mode,string[]>={
  pins:["橙色 A–D 是四块冠石，蓝色 G、H 是要留下的眉骨。纸上每条金缝都有编号。","点一个金缝编号布钉，再点同一处可以取回。最多两枚钉，能截断所在的边。观察旁路，裂纹会沿所有未封的金缝传播。","选择「落锤」后点击石块字母，只有一次机会。四块冠石脱落且双眉完整即可过关。"],
  stamp:["在「石像纸样」对照目标，点击石件上的字母取石。共有两次机会，取下的每一片都保留真实投影轮廓。","在「飞鸟纸样」挑选石片，旋转或翻面。点击或拖动右侧实印可摆放，近处会吸附到十字。聚焦实印后也可用方向键微调。","检查预印后点「盖印」。每片只能盖一次。两片落纸后，石像吻合度至少 97%，鸟印至少 93%，才算完成。"],
  shadow:["左纸是完整钥匙，右纸是当前灯位投下的影子。橙色多出来，蓝色还空着。","滑动灯位时，光从不同方向穿过折石。拖动实物只改变观察角度。标在石上的五个部位可以敲除，最多三锤。","找到合适的灯位后点「锁灯验收」。钥匙的环孔、柄和齿都要保住，投影吻合度达到 95% 即可过关。"],
  echo:["六处探点按两行三列排列。每局藏一处空腔，探点与空腔之间，每横或竖移一格算一层。","隔三层是实音，两层是短回声，一层是长回声。正中空腔会发出空鸣。纸上的衰减曲线与音色同步，关闭音效也能判断。","最多三次轻探。选择「重锤」并点向推断的位置；击中空腔，整片石壳会脱开，露出完整小像。"],
  ink:["同一块版刻着高月牙和低云带。浅墨只印较高的地方，深墨还会印出较低处。","拉动墨量，对照目标和实印。橙点表示版面过高，蓝点表示已经削过头。点击石版上 A–F 的字母削薄该区，一刀只降一级。","总共四刀，浅、深两张印分别达到 95% 才能通过。检查墨量不耗刀数。"]
};
const TOOL_ICONS:Record<string,string>={"布钉":"pin","落锤":"hammer","重锤":"hammer","轻探":"probe","看浅印":"light","看深印":"dark","转 45°":"turn","翻面":"flip"};
const FIRST_NOTE:Record<Mode,string>={
  pins:"先在图上点金缝编号布钉，再选「落锤」击中一块冠石。",stamp:"先看石像纸样，点实物上的字母取下第一片冠石。",
  shadow:"先拨动灯位，看环孔与钥匙齿怎样移到纸上。",echo:"点 A–F 轻敲。空鸣最接近空腔，实音最远。",ink:"先试浅墨与深墨。橙点多出，蓝点缺失，再决定在哪里下刀。"
};
/** 创建五个可随时切换、彼此保留现场的展台。 */
export function createWorkshop(){
  const host=el("workshop"),stage=el("ws-stage"),diagram=el<HTMLCanvasElement>("ws-diagram");
  const target=el<HTMLCanvasElement>("ws-target"),actual=el<HTMLCanvasElement>("ws-actual"),range=el<HTMLInputElement>("ws-range");
  const sessions=new Map<Mode,Exhibit>();let current:Exhibit;
  let lastCue="";const reducedMotion=matchMedia("(prefers-reduced-motion: reduce)");
  const bench=createBench(stage,(id)=>pieceHit(id),(id)=>markerHit(id));
  /** 获取某个灯位的真实投影，重复检查同一角度复用光线缓存。 */
  function shadowPrint():Uint8Array{
    const s=current.state;
    let plate=current.plates.get(s.dial);
    if(!plate){plate=projectPieces(current.work,s.dial*Math.PI/180,0);current.plates.set(s.dial,plate);}
    return solidPrint(plate,s.removed);
  }
  /** 获取石像纸样与已盖鸟翼的独立分数。 */
  function stampScores():number[]{
    const s=current.state;
    return [comparePrints(solidPrint(current.plates.get(0)!,s.removed,true),current.stoneTarget).percent,
      comparePrints(birdPrint(current.shapes,s.stamps),current.bird).percent];
  }
  /** 结束本题后保留现场和纸样，玩家仍可换光量、转动观察或切换模式。 */
  function end(won:boolean,detail:string):void{current.state.result={won,detail};current.state.note=detail;}
  /** 将一块已经取下的冠石装到印台。 */
  function hold(id:number):void{
    const s=current.state;s.held=id;s.draft={stone:id,x:56,y:59,turn:0,flip:false};s.page="bird";s.note="点击右侧纸样定位。旋转或翻面校准，再盖印。";render();
  }
  /** 盖下真实石片的位图，分别结算雕像和第二张纸。 */
  function press():void{
    const s=current.state;if(s.held<0||s.result)return;
    s.stamps.push({...s.draft});s.held=-1;playFracture(2,1);
    if(s.stamps.length===2){
      const [stone,bird]=stampScores();end(stone>=97&&bird>=93,"石像吻合 "+stone+"%（目标 97%），飞鸟吻合 "+bird+"%（目标 93%）。");
    }else{
      const waiting=s.removed.find(id=>!s.stamps.some(t=>t.stone===id));
      if(waiting!==undefined){hold(waiting);return;}
      s.page="stone";s.note="第一翼已印好。回到石像纸样取另一片石。";
    }
    render();
  }
  /** 在金缝上布钉；纸图和雕像标注共用这个入口。 */
  function pin(id:number):void{
    const s=current.state;if(s.result||id<0||id>=SEAMS.length)return;unlockSound();
    if(s.pins.includes(id)){s.pins=s.pins.filter(i=>i!==id);s.note="已取回 "+(id+1)+" 号金缝上的钉。";}
    else if(s.pins.length===2){s.note="两枚钉都已落下。点已有的钉可取回换位。";}
    else{s.pins.push(id);s.note="已截住 "+(id+1)+" 号金缝。检查是否还有旁路通向蓝色眉骨。";}
    render();
  }
  /** 标记点击由当前工具解释，不能把布钉或轻探误记为重锤。 */
  function markerHit(id:number):void{
    if(current.state.mode==="pins"&&current.state.action==="place")pin(id);else pieceHit(id);
  }
  /** 分派一次真实石面拾取，仅在该模式的合法操作里消耗资源。 */
  function pieceHit(id:number):void{
    const s=current.state;if(s.result||id<0||id>=current.work.parts.length||s.removed.includes(id))return;
    unlockSound();
    if(s.mode==="pins"){
      if(s.action==="place"){s.note="点金缝中间的编号布钉；准备好后再切到落锤。";render();return;}
      const waves=propagate(id,s.pins);s.removed=waves.flat();bench.fracture(waves);playFracture(1,s.removed.length);
      const result=pinResult(s.removed);end(result.won,result.detail);
    }else if(s.mode==="stamp"){
      if(s.removed.length>=2){s.note="两片石都已取下。到飞鸟纸样选择石片并盖印。";render();return;}
      s.removed.push(id);bench.fracture([[id]]);playFracture(1,2);hold(id);return;
    }else if(s.mode==="shadow"){
      if(id===5||s.removed.length>=3){s.note=id===5?"环柄是一体的，可以修整带字母的五处石料。":"三锤用完了。现在仍可调灯，锁定后验收。";render();return;}
      s.removed.push(id);bench.fracture([[id]]);playFracture(1,2);s.note="石片已脱落。拖动灯位，检查影子的边缘。";
    }else if(s.mode==="echo"){
      if(s.action==="place"){
        if(s.probes.includes(id)){s.note="这一处已记在纸上，复听不耗探测次数。";}
        else if(s.probes.length>=3){s.note="轻探已用完，请切到重锤。";render();return;}
        else{s.probes.push(id);s.note="已记录 "+"ABCDEF"[id]+" 点的回声。";}
        const distance=echoDistance(id,s.hollow);playEcho(distance);bench.tap(id,distance);
        if(s.probes.length===3){s.note+=" 三次轻探已用完，可选择重锤。";}
      }else{
        const won=id===s.hollow;s.removed=current.work.parts.map(p=>p.id);
        bench.fracture([[id],s.removed.filter(i=>i!==id)]);bench.reveal(!won);playFracture(1,5);
        end(won,won?"石壳沿空腔脱开，内像完整。":"锤力穿过实心石壁，损伤了内像。空腔在 "+"ABCDEF"[s.hollow]+" 点。");
      }
    }else{
      if(s.cuts.reduce((a,b)=>a+b,0)>=4)return;
      s.cuts[id]++;current.work=relief(s.cuts);bench.recut(current.work);bench.tap(id);playFracture(1,1);
      const scores=inkScores(s.cuts),won=Math.min(...scores)>=95;
      s.note="已将 "+"ABCDEF"[id]+" 区削低一级。换一下墨量，看看云纹有没有一起变淡。";
      if(won||s.cuts.reduce((a,b)=>a+b,0)===4)end(won,"浅印 "+scores[0]+"%，深印 "+scores[1]+"%，两张均须达到 95%。");
    }
    render();
  }
  /** 校样按模式选择不同的实际信号，右侧鸟印可直接放置印章。 */
  function paper():void{
    const s=current.state,isDiagram=s.mode==="pins"||s.mode==="echo";
    diagram.hidden=!isDiagram;el("ws-prints").hidden=isDiagram;actual.removeAttribute("tabindex");actual.setAttribute("aria-label","当前印样");
    el("ws-actual-cap").textContent="实印";let name="",meta="",note="";
    if(s.mode==="pins"){
      name="金缝走向";meta="A–H";note="橙色冠石须卸下，蓝色眉骨须保留。点缝上的数字布钉。";crackMap(diagram,s.pins,s.removed);
      diagram.setAttribute("aria-label","金缝连接图，A 至 D 为冠石，G、H 为眉骨");
    }else if(s.mode==="echo"){
      name="回声记录";meta="A–F";note="距离空腔由近及远：空鸣、长回声、短回声、实音。";echoMap(diagram,s.probes,s.probes.map(id=>echoDistance(id,s.hollow)));
      diagram.setAttribute("aria-label",s.probes.map(i=>"ABCDEF"[i]+" "+["空鸣","长回声","短回声","实音"][echoDistance(i,s.hollow)]).join("，")||"六处待探");
    }else{
      let expected:Uint8Array,print:Uint8Array;
      if(s.mode==="shadow"){name="灯下投影";meta="投影幕";expected=current.stoneTarget;print=shadowPrint();note="橙色多出，蓝色缺失。灯位决定墙上的影子。";}
      else if(s.mode==="ink"){name="墨量校样";meta=s.dial+"% 墨";expected=inkPrint(INK_STOCK,s.dial);print=inkPrint(s.cuts,s.dial);note="浅墨显月，深墨显云。拨动墨量可免费试印。";}
      else if(s.page==="stone"){name="石像纸样";meta="第一张";expected=current.stoneTarget;print=solidPrint(current.plates.get(0)!,s.removed,true);note="橙色冠石可取下制成翼印，墨色轮廓要留下。";}
      else{
        name="飞鸟纸样";meta="第二张";expected=current.bird;print=birdPrint(current.shapes,s.held<0?s.stamps:[...s.stamps,s.draft]);
        note=s.held<0?"已盖下的印记保留在纸上。":"点击右侧纸样的十字摆放石片，蓝色缺印，橙色溢出。";
        if(s.held>=0){actual.tabIndex=0;actual.setAttribute("aria-label","放置石片，方向键微调位置");el("ws-actual-cap").textContent="落印预览";}
      }
      drawPrint(target,print,expected,"target");drawPrint(actual,print,expected,"actual");
      if(s.mode==="stamp"&&s.page==="bird"){registration(target);registration(actual);}
    }
    el("ws-paper-title").textContent=name;el("ws-paper-meta").textContent=meta;el("ws-paper-note").textContent=note;
  }
  /** 让现场的钉线与灯位标注改变，但不改变正在飞行的石片。 */
  function marks():void{
    const s=current.state,parts=current.work.parts;
    const lines:Array<[Vec,Vec,boolean]>=s.mode==="pins"&&!s.result?SEAMS.map(([a,b],i)=>[parts[a].tip,parts[b].tip,s.pins.includes(i)]):[];
    let items:Marker[]=[];
    if(!s.result){
      if(s.mode==="pins"&&s.action==="place")items=SEAMS.map(([a,b],i)=>({id:i,at:parts[a].tip.map((v,k)=>(v+parts[b].tip[k])/2) as Vec,text:String(i+1),label:"金缝 "+(i+1),selected:s.pins.includes(i)}));
      else items=parts.filter(p=>!s.removed.includes(p.id)&&!(s.mode==="shadow"&&p.id===5)).map(p=>({id:p.id,at:p.tip,text:"ABCDEFGH"[p.id],label:"ABCDEFGH"[p.id]+" · "+p.name,selected:s.mode==="echo"&&s.probes.includes(p.id)}));
    }
    bench.labels(items,lines,s.mode==="shadow"?s.dial:null,s.mode==="ink");
  }
  /** 渲染工具组并保留键盘焦点。 */
  function controls(items:Control[],root=el("ws-actions")):void{
    const focus=root.contains(document.activeElement)?document.activeElement?.textContent:null;root.replaceChildren();
    for(const item of items){
      const b=document.createElement("button");b.textContent=item.label;if(item.pressed!==undefined)b.setAttribute("aria-pressed",String(item.pressed));
      const kind=TOOL_ICONS[item.label];
      if(kind){const icon=document.createElement("i");icon.className="ws-tool-icon";icon.dataset.kind=kind;icon.setAttribute("aria-hidden","true");b.prepend(icon);}
      if(item.primary)b.classList.add("primary");b.disabled=!!item.disabled;b.onclick=item.click;root.append(b);if(focus===item.label&&!b.disabled)b.focus({preventScroll:true});
    }
  }
  /** 当下一步首次可用时，让对应的工具轻抬一下。重复试墨或调灯不会循环提示。 */
  function cueTool(label:string):void{
    const key=current.state.mode+"/"+label;
    if(lastCue===key)return;
    lastCue=key;
    if(!label||reducedMotion.matches)return;
    const button=Array.from(el("ws-actions").querySelectorAll("button")).find(b=>b.textContent===label);
    button?.animate([{transform:"translateY(0)"},{transform:"translateY(-4px)",color:"#ffe6b7",offset:.38},{transform:"translateY(0)"}],{duration:570,easing:"ease-out"});
  }
  /** 切换观察墨量或灯位；验收时使用独立的判分条件。 */
  function dial(value:number):void{current.state.dial=value;render();}
  /** 汇总当前模式的步数、分数、纸样与下一步。 */
  function render():void{
    const s=current.state,mode=MODES[s.mode],done=!!s.result;
    host.dataset.mode=s.mode;host.style.setProperty("--accent",mode.accent);
    el("ws-name").textContent=mode.title;el("ws-subject").textContent=mode.subject;el("ws-brief").textContent=mode.brief;
    let count=0,unit="",meter="",meterName="",cue="";const actions:Control[]=[],tabs:Control[]=[];
    if(s.mode==="pins"||s.mode==="echo"){
      const pins=s.mode==="pins";count=pins?2-s.pins.length:3-s.probes.length;unit=pins?"可用止裂钉":"剩余轻探";meterName=pins?"金缝状态":"探点记录";
      if(s.action==="place"&&count===0&&!done)cue=pins?"落锤":"重锤";
      meter=pins?(s.pins.length?s.pins.map(i=>i+1).join("、")+" 号已封":"八道金缝畅通"):s.probes.length+" / 3 处";
      for(const action of ["place","hit"] as const)actions.push({label:action==="hit"?(pins?"落锤":"重锤"):(pins?"布钉":"轻探"),pressed:s.action===action,disabled:done,click:()=>{s.action=action;s.note=action==="hit"?"点击石面字母落下唯一的一锤。":FIRST_NOTE[s.mode];render();}});
    }else if(s.mode==="stamp"){
      count=2-s.removed.length;unit="可取石片";const [stone,bird]=stampScores();meterName="两张纸样";meter="石像 "+stone+"% · 鸟印 "+bird+"%";
      for(const side of ["stone","bird"] as const)tabs.push({label:side==="stone"?"石像纸样":"飞鸟纸样",pressed:s.page===side,click:()=>{s.page=side;render();}});
      if(s.page==="bird"&&!done){
        const available=s.removed.filter(id=>!s.stamps.some(t=>t.stone===id));
        for(const id of available.length>1?available:[])actions.push({label:"石片 "+"ABCDEF"[id],pressed:id===s.held,click:()=>{if(s.held!==id)hold(id);}});
        if(s.held>=0)actions.push({label:"转 45°",click:()=>{s.draft.turn=(s.draft.turn+1)%8;render();}},{label:"翻面",pressed:s.draft.flip,click:()=>{s.draft.flip=!s.draft.flip;render();}},{label:"盖印",primary:true,click:press});
      }
    }else if(s.mode==="shadow"){
      count=3-s.removed.length;unit="剩余敲击";const score=comparePrints(shadowPrint(),current.stoneTarget).percent;meterName="钥匙投影";if(score>=95&&!done)cue="锁灯验收";meter=score+"% / 95%";
      actions.push({label:"锁灯验收",primary:true,disabled:done,click:()=>{end(score>=95,"锁灯 "+s.dial+"°，钥匙投影吻合 "+score+"%（目标 95%）。");render();}});
    }else{
      count=4-s.cuts.reduce((a,b)=>a+b,0);unit="剩余下刀";const [a,b]=inkScores(s.cuts);meterName="深浅两张印";meter="浅 "+a+"% · 深 "+b+"%";
      actions.push({label:"看浅印",pressed:s.dial===0,click:()=>dial(0)},{label:"看深印",pressed:s.dial===100,click:()=>dial(100)});
    }
    controls(actions);cueTool(cue);controls(tabs,el("ws-paper-actions"));el("ws-paper-actions").hidden=!tabs.length;el("ws-actions").hidden=!actions.length;
    el("ws-count").textContent=String(count).padStart(2,"0");el("ws-unit").textContent=unit;
    el("ws-meter").textContent=meter;el("ws-meter-name").textContent=meterName;
    el("ws-range-row").hidden=s.mode!=="ink"&&s.mode!=="shadow";
    if(s.mode==="ink"||s.mode==="shadow"){
      const shadow=s.mode==="shadow";range.min=shadow?"-50":"0";range.max=shadow?"50":"100";range.step="5";range.value=String(s.dial);range.disabled=shadow&&done;
      el("ws-range-label").textContent=shadow?"灯位":"墨量";el("ws-range-value").textContent=s.dial+(shadow?"°":"%");
    }
    paper();marks();el("ws-status").textContent=s.result?"":s.note;el("ws-foot").hidden=!s.note||!!s.result;el("ws-result").hidden=!done;
    if(s.result){el("ws-result-title").textContent=s.result.won?"题面完成":"本次未成";el("ws-result-detail").textContent=s.result.detail;}
  }
  /** 切回来时按照原会话恢复石料与印样。 */
  function show(mode:Mode):void{
    let exhibit=sessions.get(mode);if(!exhibit){exhibit=prepare(mode);sessions.set(mode,exhibit);}
    current=exhibit;bench.load(exhibit.work,exhibit.state.removed);
    if(mode==="echo"&&exhibit.state.result)bench.reveal(!exhibit.state.result.won);render();
  }
  /** 重新生成当前题目，别的模式进度保留。 */
  function reset():void{const {mode}=current.state;sessions.delete(mode);show(mode);}
  range.oninput=()=>dial(Number(range.value));
  el("ws-home").onclick=bench.home;el("ws-again").onclick=reset;
  diagram.onclick=e=>{const s=current.state,r=diagram.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
    if(s.mode==="pins"){const id=graphHit(x,y,s.action==="place");if(id>=0)markerHit(id);}
    if(s.mode==="echo"){pieceHit(Math.max(0,Math.min(2,Math.floor(x*3)))+(y<.5?0:3));}
  };
  /** 更新右纸上的实物印章位置。 */
  function place(e:PointerEvent):void{
    const s=current.state;if(s.mode!=="stamp"||s.page!=="bird"||s.held<0||s.result)return;
    const r=actual.getBoundingClientRect();[s.draft.x,s.draft.y]=registerPoint((e.clientX-r.left)/r.width*PLATE_SIZE,(e.clientY-r.top)/r.height*PLATE_SIZE);paper();
  }
  actual.addEventListener("pointerdown",e=>{if(actual.tabIndex<0||e.button!==0)return;actual.setPointerCapture(e.pointerId);place(e);});
  actual.addEventListener("pointermove",e=>{if(actual.hasPointerCapture(e.pointerId))place(e);});
  actual.addEventListener("keydown",e=>{if(actual.tabIndex<0||!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key))return;e.preventDefault();const d=current.state.draft;
    d.x=Math.max(0,Math.min(111,d.x+Number(e.key==="ArrowRight")-Number(e.key==="ArrowLeft")));d.y=Math.max(0,Math.min(111,d.y+Number(e.key==="ArrowDown")-Number(e.key==="ArrowUp")));paper();
  });
  return {show,hide:bench.hide,reset,guide:(mode:Mode)=>GUIDES[mode]};
}
