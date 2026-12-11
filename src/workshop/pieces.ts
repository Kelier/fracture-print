import {cutGeometry,decodeScan,massCenter,type Geometry,type Scan,type Vec} from "../sculpt/fracture";
import nefertiti from "../sculpt/models/nefertiti";
import lincoln from "../sculpt/models/lincoln";
import {makePlate,PLATE_SIZE,PLATE_SPAN,type Plate} from "../sculpt/plate";
import {inkHeight,inkZone,INK_CENTERS,TARGET_LAMP,type Mode} from "./rules";

export interface Piece {id:number;geometry:Geometry;center:Vec;tip:Vec;name:string;faces?:number[]}
export interface Workpiece {parts:Piece[];yaw:number;pitch:number;scan?:Scan}
const SCANS:Partial<Record<"queen"|"mask",Scan>>={};
const NAMES=["左上冠","右上冠","左下冠","右下冠","左缘","右缘","左眉","右眉"];
const STAMP_NAMES=["左冠角","右冠角","冠心","额边","颊侧","肩石"];
const HEARING_NAMES=["左额","眉心","右额","左颊","下颌","右颊"];
/** 由面部的三个横向位置与两个高度确定六块相连的外壳。 */
function groupId(mode:Mode,x:number,y:number):number{
  if(mode==="echo")return (y>.04?0:3)+(x<-.18?0:x>.18?2:1);
  if(mode==="stamp"){
    const t=(y-.37)/.74;
    if(t>0&&t<1){
      const sweep=Math.sin(t*Math.PI),width=.145*Math.pow(sweep,.64)*(1-.38*t);
      const notch=.026*Math.pow(Math.max(0,Math.sin(t*25)),4);
      const axis=x<0?-.39+.025*sweep:.42+.18*sweep-.10*t;
      if(Math.abs(x-axis)<width-notch)return x<0?0:1;
    }
    return y>.60?2:y>.19?3:y>-.37?4:5;
  }
  const boundary=.045*Math.sin(x*7);
  return (y>.77+boundary?0:y>.39+boundary?2:y>.14+boundary?4:6)+(x>=0?1:0);
}
/** 大片石壳的内壁向模型内部收缩，避免平面封盖穿出完整的胸像。 */
function shellGeometry(scan:Scan,faces:number[]):Geometry{
  const g=cutGeometry(scan,faces);
  const count=new Set(g.faces.subarray(0,g.outerFaces*3)).size;
  /** 由对应外皮顶点生成内壁，边沿副本与内壁使用相同坐标。 */
  function inset(to:number,from:number):void{
    for(let j=0;j<3;j++)g.positions[to*3+j]=g.positions[from*3+j]*(j===1?.95:.81);
  }
  for(let i=0;i<count;i++)inset(i+count,i);
  for(let i=count*2;i<g.positions.length/3;i+=4){inset(i+2,i+1);inset(i+3,i);}
  return g;
}
/** 按曲面上的雕刻位置切出真实扫描件，选用面向观众的一点作指示标。 */
function fromScan(mode:"pins"|"echo"|"stamp"):Workpiece{
  const key=mode==="echo"?"mask":"queen";
  const scan=SCANS[key]??(SCANS[key]=decodeScan(key==="mask"?lincoln:nefertiti));
  const yaw=mode==="echo"?-.18:-.38,cy=Math.cos(yaw),sy=Math.sin(yaw);
  const names=mode==="echo"?HEARING_NAMES:mode==="stamp"?STAMP_NAMES:NAMES;
  const groups=names.map(()=>[] as number[]);
  for(let f=0;f<scan.areas.length;f++){
    const k=f*3,x=cy*scan.centers[k]+sy*scan.centers[k+2];groups[groupId(mode,x,scan.centers[k+1])].push(f);
  }
  const parts=groups.map((faces,id)=>{
    const center=massCenter(scan,faces),cx=cy*center[0]+sy*center[2];
    let maximum=-Infinity,tip:Vec=[...center];
    const desiredY=mode==="pins"&&id>5?.015:center[1];
    for(const f of faces){
      const k=f*3,x=scan.centers[k],y=scan.centers[k+1],z=scan.centers[k+2];
      const score=(-sy*x+cy*z)*.65-Math.abs(cy*x+sy*z-cx)*1.3-Math.abs(y-desiredY)*2.4;
      if(score>maximum){maximum=score;tip=[x,y,z];}
    }
    return {id,faces,geometry:shellGeometry(scan,faces),center,tip,name:names[id]};
  });
  return {parts,scan,yaw,pitch:.025};
}
/** 收集独立三角面和石壁法线，供钥匙和高低浮雕复用。 */
class MeshBuilder {
  positions:number[]=[];normals:number[]=[];indices:number[]=[];
  /** 写入一块四边石面。 */
  quad(a:Vec,b:Vec,c:Vec,d:Vec):void{
    const v=b.map((x,i)=>x-a[i]),w=c.map((x,i)=>x-a[i]);
    const n=[v[1]*w[2]-v[2]*w[1],v[2]*w[0]-v[0]*w[2],v[0]*w[1]-v[1]*w[0]],len=Math.hypot(...n)||1;
    const base=this.positions.length/3;for(const point of [a,b,c,d]){this.positions.push(...point);this.normals.push(...n.map(x=>x/len));}
    this.indices.push(base,base+1,base+2,base,base+2,base+3);
  }
  /** 固化网格并求中心，生成可独立飞出的完整块体。 */
  piece(id:number,name:string,tip?:Vec):Piece{
    const mesh:Geometry={positions:Float32Array.from(this.positions),normals:Float32Array.from(this.normals),faces:Uint32Array.from(this.indices),inner:new Uint8Array(this.positions.length/3),outerFaces:this.indices.length/3};
    const center:Vec=[0,0,0];for(let i=0;i<this.positions.length;i++)center[i%3]+=this.positions[i]/(this.positions.length/3);
    return {id,name,geometry:mesh,center,tip:tip??center};
  }
}
/** 在正确的灯位下，折石的环孔、柄和齿会对齐成一把钥匙。 */
function keyZone(x:number,y:number):number{
  const r=Math.hypot(x+.63,y-.18);
  if(r<.345&&r>.157 || x>-.38&&x<.92&&y>.09&&y<.25)return 5;
  if(x>.64&&x<.84&&y>-.22&&y<=.10)return 3;
  if(x>.38&&x<.50&&y>-.095&&y<=.10)return 4;
  if(x>-.17&&x<.07&&y>.22&&y<.69-.35*Math.abs(x))return 0;
  if(x>.15&&x<.34&&y>-.49&&y<.105)return 1;
  if(x>-.85&&x<-.63&&y<-.05&&y>-.43)return 2;
  return -1;
}
/** 将一枚二维钥匙沿深度折起，相机和灯可从各自独立的角度观察。 */
function foldedKey():Workpiece{
  const n=58,m=38,dx=2.25/n,dy=1.48/m;
  const builders=Array.from({length:6},()=>new MeshBuilder());
  const yaw=TARGET_LAMP*Math.PI/180;
  /** 将灯面坐标还原到三维台座。 */
  function vertex(x:number,y:number,back=false):Vec{
    const z=.44*Math.sin(3.8*x)+.34*Math.sin(5*y+x)+(back?-.17:0);
    return [Math.cos(yaw)*x-Math.sin(yaw)*z,y,Math.sin(yaw)*x+Math.cos(yaw)*z];
  }
  for(let j=0;j<m;j++)for(let i=0;i<n;i++){
    const x=-1.125+i*dx,y=-.69+j*dy,id=keyZone(x+dx/2,y+dy/2);if(id<0)continue;
    const b=builders[id],corners=[[x,y],[x+dx,y],[x+dx,y+dy],[x,y+dy]];
    const front=corners.map(([a,v])=>vertex(a,v)),back=corners.map(([a,v])=>vertex(a,v,true));
    b.quad(front[0],front[1],front[2],front[3]);b.quad(back[3],back[2],back[1],back[0]);
    [[0,-1],[1,0],[0,1],[-1,0]].forEach(([u,v],k)=>{if(keyZone(x+dx*(.5+u),y+dy*(.5+v))!==id){const q=(k+1)%4;b.quad(front[q],front[k],back[k],back[q]);}});
  }
  const names=["上脊","长垂石","环下石","长齿","短齿","环柄"];
  return {parts:builders.map((b,i)=>b.piece(i,names[i])),yaw:-.48,pitch:.13};
}
/** 重新刻出各区真实高度，并在版块之间生成侧壁。 */
export function relief(cuts:readonly number[]):Workpiece{
  const builders=Array.from({length:6},()=>new MeshBuilder()),n=46;
  /** 将纸上的坐标变成有厚度的石版。 */
  function v(x:number,y:number,h:number):Vec{return [(x-.5)*1.94,(.5-y)*1.94,-.22+h*.55];}
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const u=(x+.5)/n,w=(y+.5)/n,id=inkZone(u,w),h=inkHeight(u,w,cuts),b=builders[id];
    const corners=[[x/n,y/n],[(x+1)/n,y/n],[(x+1)/n,(y+1)/n],[x/n,(y+1)/n]];
    const top=corners.map(([i,j])=>v(i,j,h));b.quad(top[3],top[2],top[1],top[0]);
    [[0,-1],[1,0],[0,1],[-1,0]].forEach(([a,d],k)=>{
      const xx=x+a,yy=y+d,other=(xx<0||yy<0||xx>=n||yy>=n)?-.28:inkHeight((xx+.5)/n,(yy+.5)/n,cuts);
      if(other>=h-.003)return;const q=(k+1)%4;
      b.quad(top[k],top[q],v(corners[q][0],corners[q][1],other),v(corners[k][0],corners[k][1],other));
    });
  }
  return {parts:builders.map((b,i)=>{const [x,y]=INK_CENTERS[i];return b.piece(i,"版面 "+(i+1),v(x,y,inkHeight(x,y,cuts)));}),yaw:-.23,pitch:.16};
}
/** 制作展台的初始石件，原扫描件沿用已有的量化模型与许可。 */
export function workpiece(mode:Mode,cuts:readonly number[]):Workpiece{
  if(mode==="shadow")return foldedKey();if(mode==="ink")return relief(cuts);return fromScan(mode);
}
/** 按灯光角度投影所有石片，记录同一光线上相互遮住的部位。 */
export function projectPieces(work:Workpiece,yaw=work.yaw,pitch=work.pitch):Plate{
  return makePlate({islands:work.parts},yaw,"bayer8",pitch);
}
/** 同一张无透光版上的投影；移除前方的石片后，后面的石片仍会遮光。 */
export function solidPrint(plate:Plate,removed:readonly number[],dotted=false):Uint8Array{
  const gone=new Set(removed);
  return Uint8Array.from(plate.owners,(ids,k)=>Number((!dotted||plate.dots[k])&&ids.some(id=>!gone.has(id))));
}
/** 取得一块石片的实际投影边界，缩放后用作印章。 */
export function stampShape(plate:Plate,id:number):{width:number;height:number;mask:Uint8Array}{
  const pixels:number[]=[];let left=PLATE_SIZE,top=PLATE_SIZE,right=0,bottom=0;
  plate.owners.forEach((ids,k)=>{if(!ids.includes(id))return;pixels.push(k);const x=k%PLATE_SIZE,y=Math.floor(k/PLATE_SIZE);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);});
  const width=right-left+1,height=bottom-top+1,mask=new Uint8Array(width*height);
  for(const k of pixels)mask[(Math.floor(k/PLATE_SIZE)-top)*width+k%PLATE_SIZE-left]=1;
  return {width,height,mask};
}
/** 将标注的三维位置转换到固定纸样，用于提示雕刻落点。 */
export function paperPoint(point:Vec,yaw:number,pitch:number):[number,number]{
  const [x,y,z]=point,tilt=Math.sin(pitch)*y+Math.cos(pitch)*z;
  return [.5+(Math.cos(yaw)*x+Math.sin(yaw)*tilt)/PLATE_SPAN,.5-(Math.cos(pitch)*y-Math.sin(pitch)*z)/PLATE_SPAN];
}
