import { isInked } from "../vendor/matrices";

export type Vec = [number,number,number];
export type Grain = 0 | 1;
export type ModelKey = "nefertiti" | "lincoln";
export interface Scan { positions: Float32Array; normals: Float32Array; faces: Uint16Array; centers: Float32Array; areas: Float32Array }
export interface Geometry { positions: Float32Array; normals: Float32Array; faces: Uint32Array; inner: Uint8Array; outerFaces:number }
export interface Island { id:number; faces:number[]; center:Vec; area:number; adjacent:number[]; geometry:Geometry }
export interface Layout { scan:Scan; islands:Island[]; borders:{a:number;b:number;v:number;w:number}[]; seed:number; totalArea:number }
/** 用种子复现同一局的切面、裂纹和重试布局。 */
export function randomSource(seed:number):()=>number {
  return ()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};
}
/** 将量化坐标和索引展开，烘出光滑法线、三角面中心与真实面积。 */
export function decodeScan(encoded:string):Scan {
  const raw=Uint8Array.from(atob(encoded),ch=>ch.charCodeAt(0));
  const header=new Uint32Array(raw.buffer,0,2),n=header[0],t=header[1];
  const quant=new Int16Array(raw.buffer,8,n*3),positions=Float32Array.from(quant,v=>v/10000);
  const faces=new Uint16Array(raw.buffer,8+n*6,t*3),normals=new Float32Array(n*3),centers=new Float32Array(t*3),areas=new Float32Array(t);
  for(let i=0;i<t;i++){
    const a=faces[i*3]*3,b=faces[i*3+1]*3,c=faces[i*3+2]*3;
    const ux=positions[b]-positions[a],uy=positions[b+1]-positions[a+1],uz=positions[b+2]-positions[a+2];
    const vx=positions[c]-positions[a],vy=positions[c+1]-positions[a+1],vz=positions[c+2]-positions[a+2];
    const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
    areas[i]=Math.hypot(nx,ny,nz)/2;
    for(const j of [a,b,c]){normals[j]+=nx;normals[j+1]+=ny;normals[j+2]+=nz;}
    for(let k=0;k<3;k++)centers[i*3+k]=(positions[a+k]+positions[b+k]+positions[c+k])/3;
  }
  for(let j=0;j<normals.length;j+=3){const length=Math.hypot(normals[j],normals[j+1],normals[j+2])||1;for(let k=0;k<3;k++)normals[j+k]/=length;}
  return {positions,normals,faces,centers,areas};
}
/** 返回以表面积加权的质心，让细密面部网格不影响质量估计。 */
export function massCenter(scan:Scan,faces:number[]):Vec {
  let mass=0;const p:Vec=[0,0,0];
  for(const t of faces){const area=scan.areas[t];mass+=area;for(let k=0;k<3;k++)p[k]+=scan.centers[t*3+k]*area;}
  return p.map(v=>v/(mass||1)) as Vec;
}
/** 在原曲面上采样生长点并按距离切片，随机性限于当前形体和关卡种子。 */
function partition(scan:Scan,faces:number[],count:number,random:()=>number,impact?:Vec):number[][]{
  const prefix:number[]=[];let area=0;
  for(const i of faces){area+=scan.areas[i];prefix.push(area);}
  const sites:Vec[]=[];
  if(impact)sites.push(impact);
  while(sites.length<Math.min(count,faces.length)){
    let farthest:Vec=[0,0,0],best=-1;
    // 多个候选取离既有种子较远的一点，防止生成大量一像素小屑。
    for(let attempt=0;attempt<6;attempt++){
      const dart=random()*area;let lo=0,hi=faces.length-1;
      while(lo<hi){const mid=(lo+hi)>>>1;if(prefix[mid]<dart)lo=mid+1;else hi=mid;}
      const j=faces[lo]*3,p:Vec=[scan.centers[j],scan.centers[j+1],scan.centers[j+2]];
      const d=sites.reduce((min,s)=>Math.min(min,(s[0]-p[0])**2+(s[1]-p[1])**2+(s[2]-p[2])**2),Infinity);
      if(d>best){farthest=p;best=d;}
    }
    sites.push(farthest);
  }
  const buckets=sites.map(()=>[] as number[]);
  for(const f of faces){
    let nearest=0,best=Infinity;const j=f*3;
    for(let k=0;k<sites.length;k++){const s=sites[k],d=(scan.centers[j]-s[0])**2+(scan.centers[j+1]-s[1])**2+(scan.centers[j+2]-s[2])**2;
      if(d<best){nearest=k;best=d;}}
    buckets[nearest].push(f);
  }
  return buckets.filter(b=>b.length);
}
/** 取原雕像表面，沿不规则边界补上粗糙的石材断面和内壁。 */
export function cutGeometry(scan:Scan,faces:number[]):Geometry {
  const verts:number[]=[],norms:number[]=[],indices:number[]=[],inner:number[]=[];
  const locals=new Map<number,number>(),edges=new Map<number,[number,number]>();
  const vertexCount=scan.positions.length/3;
  /** 为外皮顶点建立局部索引，保留原始曲面的平滑光照。 */
  function outer(id:number):number {
    const found=locals.get(id);if(found!==undefined)return found;
    const n=verts.length/3,j=id*3;locals.set(id,n);verts.push(scan.positions[j],scan.positions[j+1],scan.positions[j+2]);norms.push(scan.normals[j],scan.normals[j+1],scan.normals[j+2]);inner.push(0);return n;
  }
  for(const t of faces){const f=t*3;
    for(let k=0;k<3;k++){
      const a=scan.faces[f+k],b=scan.faces[f+(k+1)%3];indices.push(outer(a));
      const key=Math.min(a,b)*vertexCount+Math.max(a,b);
      if(edges.has(key))edges.delete(key);else edges.set(key,[a,b]);
    }
  }
  const center=massCenter(scan,faces);
  // 把轮廓投向靠内的局部截平面，形成有厚度的石片；大断面共享法线，避免纸扇般的条纹。
  let nx=0,ny=0,nz=0,area=0;
  for(const t of faces){
    const weight=scan.areas[t];area+=weight;
    for(let k=0;k<3;k++){const n=scan.faces[t*3+k]*3;nx+=scan.normals[n]*weight;ny+=scan.normals[n+1]*weight;nz+=scan.normals[n+2]*weight;}
  }
  const length=Math.hypot(nx,ny,nz)||1;nx/=length;ny/=length;nz/=length;
  const thickness=Math.min(.29,.085+.34*Math.sqrt(area)),offset=locals.size;
  for(let i=0;i<offset;i++){
    const x=verts[i*3]-center[0],y=verts[i*3+1]-center[1],z=verts[i*3+2]-center[2],normalDistance=x*nx+y*ny+z*nz;
    verts.push(center[0]+.79*(x-nx*normalDistance)-nx*thickness,center[1]+.79*(y-ny*normalDistance)-ny*thickness,center[2]+.79*(z-nz*normalDistance)-nz*thickness);
    norms.push(-nx,-ny,-nz);inner.push(1);
  }
  const exteriorLength=indices.length;
  for(let j=0;j<exteriorLength;j+=3)indices.push(indices[j+2]+offset,indices[j+1]+offset,indices[j]+offset);
  for(const [u,v] of edges.values()){
    const a=locals.get(u)!,b=locals.get(v)!,insideA=a+offset,insideB=b+offset;
    const ux=verts[a*3]-verts[b*3],uy=verts[a*3+1]-verts[b*3+1],uz=verts[a*3+2]-verts[b*3+2];
    const vx=verts[insideA*3]-verts[b*3],vy=verts[insideA*3+1]-verts[b*3+1],vz=verts[insideA*3+2]-verts[b*3+2];
    let sx=uy*vz-uz*vy,sy=uz*vx-ux*vz,sz=ux*vy-uy*vx;const sl=Math.hypot(sx,sy,sz)||1;sx/=sl;sy/=sl;sz/=sl;
    const first=verts.length/3;
    for(const k of [b,a,insideA,insideB]){verts.push(verts[k*3],verts[k*3+1],verts[k*3+2]);norms.push(sx,sy,sz);inner.push(1);}
    indices.push(first,first+1,first+2,first,first+2,first+3);
  }
  return {positions:Float32Array.from(verts),normals:Float32Array.from(norms),faces:Uint32Array.from(indices),inner:Uint8Array.from(inner),outerFaces:faces.length};
}
/** 为一局生成表面分区并找出各个裂面真正共享的三角边。 */
export function makeLayout(scan:Scan,seed:number,count=74):Layout {
  const all=Array.from(scan.areas,(_,i)=>i);
  const buckets=partition(scan,all,count,randomSource(seed));
  const islands=buckets.map((faces,id)=>({id,faces,center:massCenter(scan,faces),area:faces.reduce((s,i)=>s+scan.areas[i],0),adjacent:[] as number[],geometry:cutGeometry(scan,faces)}));
  const vertexCount=scan.positions.length/3,ownership=new Map<number,number>(),borders:Layout["borders"]=[];
  for(const island of islands)for(const t of island.faces)for(let k=0;k<3;k++){
    const v=scan.faces[t*3+k],w=scan.faces[t*3+(k+1)%3],key=Math.min(v,w)*vertexCount+Math.max(v,w);
    const other=ownership.get(key);
    if(other===undefined){ownership.set(key,island.id);continue;}
    ownership.delete(key);if(other===island.id)continue;
    borders.push({a:other,b:island.id,v,w});
    if(!island.adjacent.includes(other)){island.adjacent.push(other);islands[other].adjacent.push(island.id);}
  }
  return {scan,islands,borders,seed,totalArea:islands.reduce((s,i)=>s+i.area,0)};
}
/** 把曲面接缝映到 dithercn 的阈值网版，两种纹向会接通不同邻块。 */
export function conducts(layout:Layout,a:number,b:number,grain:Grain):boolean {
  const i=Math.min(a,b),j=Math.max(a,b),p=layout.islands[i].center,q=layout.islands[j].center;
  const horizontal=Math.hypot(p[0]-q[0],p[2]-q[2])>Math.abs(p[1]-q[1])*1.4;
  const seed=(layout.seed^Math.imul(i+3,73856093)^Math.imul(j+17,19349663))>>>0;
  return isInked("bayer8",(seed>>>7)+(grain?3:0),seed>>>13,horizontal===(grain===0)?.36:.14);
}
/** 击点周围先震开两块，随后沿金缝逐波传播，已经脱落的部分不能再次计分。 */
export function strikeWaves(layout:Layout,alive:ReadonlySet<number>,id:number,point:Vec,grain:Grain):number[][]{
  if(!alive.has(id))return [];
  const neighbors=layout.islands[id].adjacent.filter(i=>alive.has(i)).sort((a,b)=>dist(layout.islands[a].center,point)-dist(layout.islands[b].center,point));
  const first=[id,...neighbors.slice(0,2)],seen=new Set(first),waves=[first];
  for(let depth=0;depth<3;depth++){
    const next:number[]=[];
    for(const a of waves[depth])for(const b of layout.islands[a].adjacent){
      if(alive.has(b)&&!seen.has(b)&&conducts(layout,a,b,grain)){next.push(b);seen.add(b);}
    }
    if(!next.length)break;waves.push(next);
  }
  return waves;
}
/** 比较两点距离时省略平方根。 */
function dist(a:Vec,b:Vec):number{return (a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;}
/** 在命中时才用实际落点进行二次切分，得到能独立翻滚的原表面碎片。 */
export function splinters(layout:Layout,id:number,point:Vec,seed:number):{geometry:Geometry;center:Vec}[]{
  return partition(layout.scan,layout.islands[id].faces,4,randomSource(seed),point).map(faces=>({geometry:cutGeometry(layout.scan,faces),center:massCenter(layout.scan,faces)}));
}
