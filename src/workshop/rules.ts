import { isInked } from "../vendor/matrices";
import { comparePrints, PLATE_SIZE } from "../sculpt/plate";

export const MODES = {
  pins:{name:"止裂钉",title:"留眉",subject:"娜芙蒂蒂 · 王冠",brief:"用两枚钉截住金缝，再用一锤卸下四块冠石。两侧眉骨都要留下。",accent:"#f2ba75"},
  stamp:{name:"借石成画",title:"借翼",subject:"娜芙蒂蒂 · 双纸拓印",brief:"照着石像纸样取下两片冠石。把它们转向、翻面，在第二张纸上印成飞鸟的双翼。",accent:"#e7a492"},
  shadow:{name:"影中藏物",title:"旧钥",subject:"折石 · 定向投影",brief:"转动灯，找出折石里的钥匙。三锤之内修掉多余的影子，再锁定灯位验收。",accent:"#edcb79"},
  echo:{name:"听石",title:"空壳",subject:"林肯面模 · 藏像",brief:"小像藏在外壳里。轻敲三次，从回声判断空腔的位置，再落下唯一的一记重锤。",accent:"#9ac9c4"},
  ink:{name:"深浅两印",title:"月出",subject:"浮雕 · 月与云",brief:"浅墨印出月牙，深墨托出云纹。推拉墨量查出凸起的版面，用四刀把两张印样修准。",accent:"#b0b9e2"}
} as const;
export type Mode = keyof typeof MODES;
export interface Result { won:boolean; detail:string }
export interface Transfer { stone:number; x:number; y:number; turn:number; flip:boolean }
export interface Session {
  mode:Mode; removed:number[]; pins:number[]; action:"place"|"hit"; probes:number[]; hollow:number;
  dial:number; cuts:number[]; stamps:Transfer[]; held:number; draft:Transfer; page:"stone"|"bird";
  result:Result|null; note:string;
}
/** 各展台独立开局；只有听石每次重取一处空腔。 */
export function newSession(mode:Mode,hollow=Math.floor(Math.random()*6)):Session{
  return {mode,removed:[],pins:[],action:"place",probes:[],hollow,dial:mode==="shadow"?-30:0,
    cuts:[0,0,0,0,0,0],stamps:[],held:-1,draft:{stone:-1,x:56,y:56,turn:0,flip:false},page:"stone",result:null,note:""};
}
export const SEAMS:ReadonlyArray<readonly[number,number]>=[[0,1],[0,2],[1,3],[2,3],[2,4],[3,5],[4,6],[5,7]];
/** 从落锤点逐层扩散。钉截断一条边，另一条路仍可绕到背后。 */
export function propagate(origin:number,pins:readonly number[]):number[][]{
  const waves=[[origin]],seen=new Set([origin]);
  for(let i=0;i<waves.length;i++){
    const row:number[]=[];
    for(const from of waves[i])SEAMS.forEach(([a,b],edge)=>{
      const to=a===from?b:b===from?a:-1;
      if(to>=0&&!seen.has(to)&&!pins.includes(edge)){row.push(to);seen.add(to);}
    });
    if(row.length)waves.push(row);
  }
  return waves;
}
/** 检验冠石是否全部脱落且两道眉骨均被保住。 */
export function pinResult(ids:readonly number[]):Result{
  const crowns=[0,1,2,3].filter(id=>ids.includes(id)).length;
  const brows=[6,7].filter(id=>!ids.includes(id)).length;
  return {won:crowns===4&&brows===2,detail:"卸下 "+crowns+" / 4 块冠石，保住 "+brows+" / 2 处眉骨。"};
}
/** 探点按两排三列布置，回声越长表示越靠近空腔。 */
export function echoDistance(site:number,hollow:number):number{
  return Math.abs(site%3-hollow%3)+Math.abs(Math.floor(site/3)-Math.floor(hollow/3));
}
export const TARGET_LAMP=25;
export const INK_STOCK=[1,0,2,0,1,0] as const;
export const INK_CENTERS=[[.23,.25],[.53,.18],[.78,.32],[.20,.64],[.55,.61],[.77,.83]] as const;
/** 通过略带起伏的界线给浮雕划定六个可下刀的面。 */
export function inkZone(x:number,y:number):number{
  let winner=0,nearest=Infinity;
  INK_CENTERS.forEach(([a,b],id)=>{const d=(x-a)**2+(y-b)**2+.006*Math.sin(x*12+y*8+id);if(d<nearest){winner=id;nearest=d;}});
  return winner;
}
/** 求版面成品高度，月牙高于云带，可以分别显影。 */
export function reliefHeight(x:number,y:number):number{
  const moon=((x-.51)/.245)**2+((y-.41)/.28)**2<1 && ((x-.61)/.225)**2+((y-.32)/.244)**2>1;
  const arch=.64+.04*Math.cos(x*16);
  const cloud=((x-.48)/.38)**2+((y-arch)/.085)**2<1 || ((x-.7)/.22)**2+((y-.74)/.048)**2<1;
  return moon?.84:cloud?.48:.10;
}
/** 计算刀痕后的局部高度；削过头会同时影响浅印和深印。 */
export function inkHeight(x:number,y:number,cuts:readonly number[]):number{
  const zone=inkZone(x,y);return Math.max(.02,reliefHeight(x,y)+.19*(INK_STOCK[zone]-cuts[zone]));
}
/** 按真实浮雕高度和墨量逐像素套用 Bayer 阈值。 */
export function inkPrint(cuts:readonly number[],density:number):Uint8Array{
  const out=new Uint8Array(PLATE_SIZE**2);
  const threshold=.62-.36*density/100;
  for(let y=5;y<PLATE_SIZE-5;y++)for(let x=5;x<PLATE_SIZE-5;x++){
    const h=inkHeight((x-5)/(PLATE_SIZE-10),(y-5)/(PLATE_SIZE-10),cuts);
    const tone=Math.min(.94,Math.max(0,(h-threshold)*3.8));
    out[y*PLATE_SIZE+x]=Number(isInked("bayer8",x,y,tone));
  }
  return out;
}
/** 两次验收始终使用固定的浅、深墨量，与检查滑杆的瞬时位置无关。 */
export function inkScores(cuts:readonly number[]):number[]{
  return [0,100].map(d=>comparePrints(inkPrint(cuts,d),inkPrint(INK_STOCK,d)).percent);
}
