interface Speck {x:number;y:number;vx:number;vy:number;size:number;roll:number;spin:number;age:number;life:number;type:number;shade:number}
interface ImpactRing{x:number;y:number;age:number;force:number;arms:number[][]}
const CHIPS=["#f3e4c7","#a19489","#d8c9af","#605963","#b79a71"];
/** 创建贴着命中点发散的断纹、矿物碎屑、残尘与冲击波。 */
export function createEffects(canvas:HTMLCanvasElement) {
  const ctx=canvas.getContext("2d")!;
  let width=1,height=1;const specks:Speck[]=[],rings:ImpactRing[]=[];
  /** 根据 CSS 尺寸调整坐标系，碎片在不同 DPR 的设备上保持同样速度。 */
  function resize():void {const rect=canvas.getBoundingClientRect();width=Math.max(1,rect.width);height=Math.max(1,rect.height);const d=Math.min(devicePixelRatio,1.5);canvas.width=width*d;canvas.height=height*d;ctx.setTransform(d,0,0,d,0,0);}
  /** 每击独立生成多叉裂纹和尺度不同的弹道，密集点击也能累积。 */
  function burst(nx:number,ny:number,force:number,reduced:boolean):void {
    const x=nx*width,y=ny*height,scale=Math.min(width,height)/560;
    const count=Math.round((reduced?13:105)*force);
    for(let i=0;i<count;i++){
      const a=Math.random()*Math.PI*2,s=(80+Math.random()**.7*460)*scale*force*(reduced?.25:1);
      const type=i%8===0?2:i%4===0?1:0;
      specks.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s*.85-40*scale,size:(type===2?6+Math.random()*9:1.8+Math.random()**2*9)*scale,roll:Math.random()*6.28,spin:(Math.random()-.5)*14,age:0,life:(.36+Math.random()*.61)*(reduced?.6:1),type,shade:Math.floor(Math.random()*5)});
    }
    if(!reduced){
      const arms:number[][]=[];
      for(let i=0;i<9;i++){const a=(i+Math.random()*.58)*Math.PI*2/9,dist=(24+Math.random()*55)*scale*force;
        arms.push([Math.cos(a)*dist,Math.sin(a)*dist,(Math.random()-.5)*dist*.35]);}
      rings.push({x,y,age:0,force:force*scale,arms});
    }
    if(specks.length>950)specks.splice(0,specks.length-950);
  }
  /** 同一更新循环中按材质分别绘制有重量的石片、金屑和消散的粉尘。 */
  function draw(dt:number):void {
    ctx.clearRect(0,0,width,height);
    for(let i=rings.length-1;i>=0;i--){const ring=rings[i];ring.age+=dt;const t=ring.age/.43;if(t>=1){rings.splice(i,1);continue;}
      ctx.save();ctx.translate(ring.x,ring.y);
      if(t<.33){const radius=(9+46*t)*ring.force,flash=ctx.createRadialGradient(0,0,0,0,0,radius);flash.addColorStop(0,"rgba(255,244,210,.9)");flash.addColorStop(1,"rgba(253,174,67,0)");ctx.globalAlpha=1-t*3;ctx.fillStyle=flash;ctx.fillRect(-radius,-radius,radius*2,radius*2);}
      ctx.globalAlpha=(1-t)**1.3*.9;ctx.strokeStyle="#ffe7ac";ctx.lineWidth=(1-t)*2+.5;
      ctx.beginPath();ctx.ellipse(0,0,Math.max(1,t*141*ring.force),Math.max(1,t*95*ring.force),-.34,0,Math.PI*2);ctx.stroke();
      for(const [x,y,j] of ring.arms){const s=Math.min(1,t*5);ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo((x*.35+j)*s,(y*.35-j)*s);ctx.lineTo(x*.63*s,y*.63*s);ctx.lineTo(x*s,y*s);ctx.stroke();}
      ctx.restore();
    }
    for(let i=specks.length-1;i>=0;i--){const p=specks[i];p.age+=dt;if(p.age>=p.life){specks.splice(i,1);continue;}
      const t=p.age/p.life,oldX=p.x,oldY=p.y;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vx*=Math.exp(-dt*1.3);p.vy+=dt*(p.type===2?25:290);p.roll+=p.spin*dt;
      ctx.save();ctx.globalAlpha=(1-t)**.8;
      if(p.type===1){ctx.strokeStyle="#ffca7a";ctx.lineWidth=Math.max(.7,p.size*.37);ctx.beginPath();ctx.moveTo(oldX-p.vx*.026,oldY-p.vy*.026);ctx.lineTo(p.x,p.y);ctx.stroke();}
      else if(p.type===2){const r=p.size*(1+t*1.6);const g=ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,r);g.addColorStop(0,"rgba(227,211,185,.42)");g.addColorStop(1,"rgba(185,160,140,0)");ctx.fillStyle=g;ctx.fillRect(p.x-r,p.y-r,r*2,r*2);}
      else{ctx.translate(p.x,p.y);ctx.rotate(p.roll);ctx.fillStyle=CHIPS[p.shade];ctx.beginPath();ctx.moveTo(-p.size,-p.size*.4);ctx.lineTo(p.size*.66,-p.size*.79);ctx.lineTo(p.size*.35,p.size);ctx.closePath();ctx.fill();if(p.size>3){ctx.fillStyle="#ecd6af";ctx.globalAlpha*=.72;ctx.beginPath();ctx.moveTo(-p.size,-p.size*.4);ctx.lineTo(p.size*.66,-p.size*.79);ctx.lineTo(p.size*.05,p.size*.1);ctx.fill();}}
      ctx.restore();
    }
  }
  /** 清理上个展件遗留的粒子。 */
  function clear():void{specks.length=0;rings.length=0;ctx.clearRect(0,0,width,height);}
  return {resize,burst,draw,clear,active:()=>specks.length>0||rings.length>0};
}
