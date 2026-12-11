import { BAYER_8, getThresholdMap, type DitherMatrix } from "../vendor/matrices";
import { conducts, type Geometry, type Layout, type Grain, type Vec } from "./fracture";

export interface Body { uid:number; island:number; mesh:Geometry; center:Vec; off:Vec; angle:Vec; velocity:Vec; spin:Vec; state:"solid"|"flying"; delay:number; born:number; heat:number; exposed:boolean }
export interface Camera { yaw:number; pitch:number; shakeX:number; shakeY:number; zoom:number }
export interface Contact { body:Body; point:Vec }
export interface Renderer { setSurface:(lamp:number|null,relief:boolean)=>void; setMatrix:(key:DitherMatrix)=>void; canvas:HTMLCanvasElement; draw:(bodies:Body[],camera:Camera,highlight:Set<number>)=>void; pick:(x:number,y:number,bodies:Body[],camera:Camera)=>Contact|null; seams:(layout:Layout,alive:ReadonlySet<number>,grain:Grain|2)=>void; screen:(v:Vec,c:Camera)=>Vec; resize:()=>void }
type Mat=Float32Array;
/** 返回列主序的偏航、俯仰和滚转矩阵，与 GPU 共享相机约定。 */
function rotation(a:number,b:number,c:number):Mat {
  const x=Math.cos(a),s=Math.sin(a),y=Math.cos(b),t=Math.sin(b),z=Math.cos(c),u=Math.sin(c);
  return new Float32Array([x*z+s*t*u,y*u,-s*z+x*t*u,-x*u+s*t*z,y*z,s*u+x*t*z,s*y,-t,x*y]);
}
/** 将点转换进给定旋转坐标系。 */
function apply(m:Mat,x:number,y:number,z:number):Vec{return [m[0]*x+m[3]*y+m[6]*z,m[1]*x+m[4]*y+m[7]*z,m[2]*x+m[5]*y+m[8]*z];}
/** 正交相机的逆变换，供深度拾取还原表面落点。 */
function undo(m:Mat,x:number,y:number,z:number):Vec{return [m[0]*x+m[1]*y+m[2]*z,m[3]*x+m[4]*y+m[5]*z,m[6]*x+m[7]*y+m[8]*z];}
const VERTEX = `
attribute vec3 position, normal;
attribute float interior;
uniform mat3 spin, view;
uniform vec3 pivot, shift;
uniform vec4 projection;
varying vec3 N, W;
varying float cut, depth;
void main(){
  W=spin*(position-pivot)+pivot+shift;
  vec3 p=view*W;
  N=view*spin*normal;cut=interior;depth=p.z;
  gl_Position=vec4(p.xy*projection.xy+projection.zw,-p.z/6.,1.);
}`;
const PIXEL = `
precision highp float;
varying vec3 N,W;varying float cut,depth;
uniform sampler2D bayer;
uniform float matrixSize, reliefInk;
uniform vec3 lightDirection;
uniform float pickMode, identifier, warmth, hint, lineMode;
void main(){
 if(pickMode>.5){
   float d=floor(clamp((depth+6.)/12.,0.,1.)*65535.+.5);
   gl_FragColor=vec4(mod(identifier,256.),floor(identifier/256.),mod(d,256.),floor(d/256.))/255.;return;
 }
 if(lineMode>.5){gl_FragColor=vec4(.95,.63,.27,.88);return;}
 vec3 n=normalize(N);if(!gl_FrontFacing)n=-n;
 float diffuse=dot(n,normalize(lightDirection));
 float rim=pow(1.-abs(n.z),3.);
 float level=clamp(.31+.64*diffuse+.15*max(0.,-n.x)+.12*rim,0.,1.);
 float noise=texture2D(bayer,(mod(floor(gl_FragCoord.xy/2.15),matrixSize)+.5)/matrixSize).r;
 float ramp=floor(level*2.+(1.-noise))*.5;
 vec3 stone=mix(vec3(.125,.118,.162),vec3(.976,.927,.790),ramp);
 stone+=vec3(.16,.095,.035)*pow(max(0.,dot(n,normalize(vec3(-.30,.44,1.)))),16.);
 float heightInk=clamp(((W.z+.22)/.55-.22)*.93,0.,.85);
 stone=mix(stone,vec3(.14,.16,.23),reliefInk*step(noise+.005,heightInk)*.86);
 vec3 raw=mix(vec3(.25,.22,.205),vec3(.84,.75,.59),clamp(.40+.55*diffuse+.14*noise,0.,1.));
 vec3 ink=mix(stone,raw,step(.5,cut));ink=mix(ink,vec3(.98,.64,.26),hint*.46);
 ink=mix(ink,vec3(1.,.75,.36),clamp(warmth,0.,1.)*.76);
 gl_FragColor=vec4(ink,1.);
}`;
/** 建立正交三维印台；WebGL 不可用时用同一曲面和深度规则做软件绘制。 */
export function createRenderer(host:HTMLElement):Renderer {
  let canvas=document.createElement("canvas");host.prepend(canvas);
  let gl=canvas.getContext("webgl",{alpha:true,antialias:true,preserveDrawingBuffer:true,premultipliedAlpha:false});
  let width=1,height=1,scale=1;
  let gpu:ReturnType<typeof makeGpu>|null=null;
  if(gl){try{gpu=makeGpu(gl);}catch{gl=null;}}
  let fallback:CanvasRenderingContext2D|null=null;
  if(!gpu){canvas.remove();canvas=document.createElement("canvas");host.prepend(canvas);fallback=canvas.getContext("2d")!;}
  canvas.setAttribute("aria-label","可旋转、可击碎的三维雕像");
  host.dataset.renderer=gpu?"webgl":"canvas";
  let lines=new Float32Array(0);
  let matrix=BAYER_8, lampAngle:number|null=null, reliefInk=false;
  /** 灯位属于石件所在的空间，转动观察相机时保持同一束入射光。 */
  function lighting(view:Mat):Vec {
    return lampAngle===null?[-.67,.72,.72]:apply(view,-Math.sin(lampAngle),.38,Math.cos(lampAngle));
  }
  /** 浮雕的高处保留版墨，灯影展台用可调角度照亮石件。 */
  function setSurface(lamp:number|null,relief:boolean):void {
    lampAngle=lamp===null?null:lamp*Math.PI/180;reliefInk=relief;
  }
  /** 当前关卡的实际网版同时驱动石面印色和纸样。 */
  function setMatrix(key:DitherMatrix):void {matrix=getThresholdMap(key);gpu?.setMatrix(matrix);}
  /** 根据展台大小缩放，窄屏仍然能点到完整的胸像。 */
  function resize():void {
    const rect=host.getBoundingClientRect(),ratio=gpu?Math.min(1.55,devicePixelRatio):Math.min(1,650/Math.max(1,rect.height));
    width=Math.max(1,Math.round(rect.width*ratio));height=Math.max(1,Math.round(rect.height*ratio));
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;gpu?.resize(width,height);}
    scale=Math.min(height*.37,width*.40);
  }
  /** 与着色器一致的像素空间投影。 */
  function screen(v:Vec,c:Camera):Vec{const p=apply(rotation(c.yaw,c.pitch,0),...v),s=scale*c.zoom;return [(width*.50+p[0]*s+c.shakeX)/width,(height*.52-p[1]*s+c.shakeY)/height,p[2]];}
  /** 移除已经破碎的缝线，并从当前网版挑出导通的真实网格接缝。 */
  function seams(layout:Layout,alive:ReadonlySet<number>,grain:Grain|2):void {
    const list:number[]=[],pos=layout.scan.positions;
    for(const e of layout.borders)if(grain!==2&&alive.has(e.a)&&alive.has(e.b)&&conducts(layout,e.a,e.b,grain)){
      for(const v of [e.v,e.w])list.push(pos[v*3],pos[v*3+1],pos[v*3+2]);
    }
    lines=Float32Array.from(list);gpu?.lines(lines);
  }
  /** 共用投影参数，避免拾取缓冲和显示画布因像素比例不同产生错位。 */
  function projection(c:Camera):Float32Array{return new Float32Array([scale*c.zoom*2/width,scale*c.zoom*2/height,c.shakeX*2/width,-.04-c.shakeY*2/height]);}
  /** 投影软件三角面，用于无 WebGL 设备显示和点击拾取。 */
  function software(bodies:Body[],c:Camera,highlight:Set<number>,px?:number,py?:number):Contact|null {
    const view=rotation(c.yaw,c.pitch,0),size=scale*c.zoom,ox=width*.5+c.shakeX,oy=height*.52+c.shakeY;
    const light=lighting(view);
    const triangles:{x:number[];z:number;color:string}[]=[];let best=-Infinity,contact:Contact|null=null;
    for(const body of bodies){
      const g=body.mesh,spin=rotation(...body.angle),verts=new Float32Array(g.positions.length);
      for(let i=0;i<verts.length;i+=3){const a=apply(spin,g.positions[i]-body.center[0],g.positions[i+1]-body.center[1],g.positions[i+2]-body.center[2]);const b=apply(view,a[0]+body.center[0]+body.off[0],a[1]+body.center[1]+body.off[1],a[2]+body.center[2]+body.off[2]);verts[i]=ox+b[0]*size;verts[i+1]=oy-b[1]*size;verts[i+2]=b[2];}
      for(let k=0,limit=body.exposed?g.faces.length:g.outerFaces*3;k<limit;k+=3){
        const ia=g.faces[k]*3,ib=g.faces[k+1]*3,ic=g.faces[k+2]*3;
        const x=verts[ia],y=verts[ia+1],bx=verts[ib],by=verts[ib+1],cx=verts[ic],cy=verts[ic+1],den=(by-cy)*(x-cx)+(cx-bx)*(y-cy);
        if(den>=-.01)continue;
        if(px!==undefined&&py!==undefined){
          const u=((by-cy)*(px-cx)+(cx-bx)*(py-cy))/den,v=((cy-y)*(px-cx)+(x-cx)*(py-cy))/den,w=1-u-v;
          if(u<0||v<0||w<0)continue;const z=u*verts[ia+2]+v*verts[ib+2]+w*verts[ic+2];
          if(z>best){best=z;contact={body,point:undo(view,(px-ox)/size,(oy-py)/size,z)};}
        }else{
          const n=apply(view,...apply(spin,g.normals[ia],g.normals[ia+1],g.normals[ia+2]));const lit=Math.max(.09,Math.min(1,.30+.56*(lampAngle===null?(-n[0]*.65+n[1]*.68+n[2]*.65):(n[0]*light[0]+n[1]*light[1]+n[2]*light[2]))));
          const residual=reliefInk?Math.min(.85,Math.max(0,((g.positions[ia+2]+.22)/.55-.22)*.93)):0;
          const tone=28+Math.floor(lit*(1-residual)*205);const raw=g.inner[g.faces[k]],hot=body.heat>.1||highlight.has(body.island);
          triangles.push({x:[x,y,bx,by,cx,cy],z:verts[ia+2]+verts[ib+2]+verts[ic+2],color:hot?"#dfae70":"rgb("+tone+","+Math.floor(tone*(raw?.79:.96))+","+Math.floor(tone*(raw?.52:.86))+")"});
        }
      }
    }
    if(px===undefined && fallback){
      fallback.clearRect(0,0,width,height);triangles.sort((a,b)=>a.z-b.z);
      for(const t of triangles){const p=t.x;fallback.beginPath();fallback.moveTo(p[0],p[1]);fallback.lineTo(p[2],p[3]);fallback.lineTo(p[4],p[5]);fallback.closePath();fallback.fillStyle=t.color;fallback.fill();}
      // 软件路径也用同一张阈值表量化石面。金色的受击反馈保留原色。
      const print=fallback.getImageData(0,0,width,height),bits=print.data;
      for(let k=0;k<bits.length;k+=4){
        if(!bits[k+3] || bits[k]-bits[k+1]>30)continue;
        const x=Math.floor((k/4%width)/2),y=Math.floor(Math.floor(k/4/width)/2);
        const threshold=matrix.thresholds[(y%matrix.size)*matrix.size+x%matrix.size];
        const t=Math.max(0,Math.min(2,Math.floor((bits[k]-28)/205*2+1-threshold)))/2;
        bits[k]=33+211*t;bits[k+1]=31+200*t;bits[k+2]=42+158*t;
      }
      fallback.putImageData(print,0,0);
      // 软件绘制也用可见表面上的接缝作读图提示，背面的缝不透印。
      for(let i=0;i<lines.length;i+=6){const a=screen([lines[i],lines[i+1],lines[i+2]],c),b=screen([lines[i+3],lines[i+4],lines[i+5]],c);
        if(a[2]<.07||b[2]<.07)continue;fallback.strokeStyle="#ecaf65";fallback.lineWidth=1;fallback.beginPath();fallback.moveTo(a[0]*width,a[1]*height);fallback.lineTo(b[0]*width,b[1]*height);fallback.stroke();}
    }
    return contact;
  }
  /** 绘制当前雕像和仍在飞行的石片。 */
  function draw(bodies:Body[],c:Camera,h:Set<number>):void {if(gpu){const view=rotation(c.yaw,c.pitch,0);gpu.surface(lighting(view),reliefInk);gpu.draw(bodies,view,projection(c),h,false);}else software(bodies,c,h);}
  /** 在离屏编号和深度缓冲中读取真正被击中的曲面。 */
  function pick(x:number,y:number,bodies:Body[],c:Camera):Contact|null{
    if(!gpu)return software(bodies,c,new Set(),x*width,y*height);
    const view=rotation(c.yaw,c.pitch,0);gpu.draw(bodies,view,projection(c),new Set(),true);
    const sample=gpu.pixel(x,y);const body=bodies.find(o=>o.uid===sample[0]);if(!body)return null;
    return {body,point:undo(view,((x-.5)*width-c.shakeX)/(scale*c.zoom),((.52-y)*height+c.shakeY)/(scale*c.zoom),sample[1])};
  }
  resize();return {canvas,resize,seams,screen,draw,pick,setMatrix,setSurface};
}
/** 管理静态网格缓存和深度拾取帧缓冲，碎块退场后即释放显存。 */
function makeGpu(gl:WebGLRenderingContext){
  /** 编译游戏自有的网点材质，并报告真正的编译失败。 */
  function shader(kind:number,source:string):WebGLShader{const s=gl.createShader(kind)!;gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s)||"着色器未就绪");return s;}
  const program=gl.createProgram()!;gl.attachShader(program,shader(gl.VERTEX_SHADER,VERTEX));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,PIXEL));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error("材质未链接");gl.useProgram(program);
  const u=Object.fromEntries("spin view pivot shift projection pickMode identifier warmth hint lineMode bayer matrixSize lightDirection reliefInk".split(" ").map(n=>[n,gl.getUniformLocation(program,n)]));
  const pos=gl.getAttribLocation(program,"position"),normal=gl.getAttribLocation(program,"normal"),cut=gl.getAttribLocation(program,"interior");
  const bayer=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,bayer);gl.texImage2D(gl.TEXTURE_2D,0,gl.LUMINANCE,8,8,0,gl.LUMINANCE,gl.UNSIGNED_BYTE,Uint8Array.from(BAYER_8.thresholds,v=>v*255));gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.uniform1i(u.bayer,0);
  /** 向着色器上传引擎阈值表，蓝噪和 Bayer 具有不同的周期。 */
  function setMatrix(matrix:typeof BAYER_8):void{
    gl.bindTexture(gl.TEXTURE_2D,bayer);gl.uniform1f(u.matrixSize,matrix.size);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.LUMINANCE,matrix.size,matrix.size,0,gl.LUMINANCE,gl.UNSIGNED_BYTE,Uint8Array.from(matrix.thresholds,v=>Math.round(v*255)));
  }
  setMatrix(BAYER_8);
  const fb=gl.createFramebuffer(),target=gl.createTexture(),depth=gl.createRenderbuffer(),lineBuf=gl.createBuffer();
  const cache=new Map<Geometry,{buffers:WebGLBuffer[];n:number}>();let width=1,height=1,lineCount=0;
  /** 重新分配与显示画布相同大小的点击缓冲。 */
  function resize(w:number,h:number):void{width=w;height=h;gl.bindTexture(gl.TEXTURE_2D,target);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.bindRenderbuffer(gl.RENDERBUFFER,depth);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,w,h);gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,target,0);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.bindTexture(gl.TEXTURE_2D,bayer);}
  /** 将每一块的固定网格一次性上传到 GPU。 */
  function upload(g:Geometry){const arrays=[g.positions,g.normals,Float32Array.from(g.inner),Uint16Array.from(g.faces)];const buffers=arrays.map((a,i)=>{const buf=gl.createBuffer()!,t=i===3?gl.ELEMENT_ARRAY_BUFFER:gl.ARRAY_BUFFER;gl.bindBuffer(t,buf);gl.bufferData(t,a,gl.STATIC_DRAW);return buf;});const info={buffers,n:g.faces.length};cache.set(g,info);return info;}
  /** 切换拾取或可见绘制通道，相同几何和深度顺序保证所见即所点。 */
  function draw(bodies:Body[],view:Mat,projection:Float32Array,h:Set<number>,picking:boolean){
    gl.bindFramebuffer(gl.FRAMEBUFFER,picking?fb:null);gl.viewport(0,0,width,height);gl.disable(gl.DITHER);gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(u.pickMode,picking?1:0);gl.uniform1f(u.lineMode,0);gl.uniformMatrix3fv(u.view,false,view);gl.uniform4fv(u.projection,projection);
    gl.enableVertexAttribArray(pos);gl.enableVertexAttribArray(normal);gl.enableVertexAttribArray(cut);const used=new Set<Geometry>();
    for(const b of bodies){const g=b.mesh,entry=cache.get(g)||upload(g);used.add(g);
      gl.uniform1f(u.identifier,b.uid);gl.uniform1f(u.warmth,b.heat);gl.uniform1f(u.hint,b.state==="solid"&&h.has(b.island)?1:0);gl.uniformMatrix3fv(u.spin,false,rotation(...b.angle));gl.uniform3fv(u.pivot,b.center);gl.uniform3fv(u.shift,b.off);
      for(const [j,attr,n] of [[0,pos,3],[1,normal,3],[2,cut,1]]){gl.bindBuffer(gl.ARRAY_BUFFER,entry.buffers[j]);gl.vertexAttribPointer(attr,n,gl.FLOAT,false,0,0);}
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,entry.buffers[3]);gl.drawElements(gl.TRIANGLES,b.exposed?entry.n:g.outerFaces*3,gl.UNSIGNED_SHORT,0);
    }
    if(!picking){for(const [g,entry] of cache)if(!used.has(g)){entry.buffers.forEach(buf=>gl.deleteBuffer(buf));cache.delete(g);}
      if(lineCount){gl.disableVertexAttribArray(normal);gl.disableVertexAttribArray(cut);gl.vertexAttrib3f(normal,0,0,1);gl.vertexAttrib1f(cut,0);gl.uniform1f(u.lineMode,1);gl.uniformMatrix3fv(u.spin,false,rotation(0,0,0));gl.uniform3f(u.pivot,0,0,0);gl.uniform3f(u.shift,0,0,.0002);gl.bindBuffer(gl.ARRAY_BUFFER,lineBuf);gl.vertexAttribPointer(pos,3,gl.FLOAT,false,0,0);gl.drawArrays(gl.LINES,0,lineCount);}
    }
  }
  /** 读取一个 RGBA 像素，同时解码碎块编号和视图深度。 */
  function pixel(x:number,y:number):Vec{const out=new Uint8Array(4);gl.readPixels(Math.min(width-1,Math.max(0,Math.floor(x*width))),Math.min(height-1,Math.max(0,Math.floor((1-y)*height))),1,1,gl.RGBA,gl.UNSIGNED_BYTE,out);gl.bindFramebuffer(gl.FRAMEBUFFER,null);return [out[0]+256*out[1],(out[2]+256*out[3])/65535*12-6,0];}
  /** 传入当前可见的金色导通缝。 */
  function lines(a:Float32Array):void{lineCount=a.length/3;gl.bindBuffer(gl.ARRAY_BUFFER,lineBuf);gl.bufferData(gl.ARRAY_BUFFER,a,gl.DYNAMIC_DRAW);}
  /** 在同一材质上更新当前展台的灯位和浮雕墨层。 */
  function surface(light:Vec,relief:boolean):void{gl.uniform3fv(u.lightDirection,light);gl.uniform1f(u.reliefInk,relief?1:0);}
  return {resize,draw,pixel,lines,setMatrix,surface};
}
