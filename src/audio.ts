let context: AudioContext | undefined;
let enabled = true;
/** 从真实输入事件解锁音频，无法使用音频的设备仍可继续游戏。 */
export function unlockSound(): void {
  if (!enabled) return;
  try {
    context ??= new AudioContext();
    if (context.state === "suspended") void context.resume().catch(() => undefined);
  } catch { /* 不支持音频时保留画面反馈。 */ }
}
/** 在设置栏切换全部音效。 */
export function setSound(value: boolean): void { enabled = value; }
/** 混合短噪声、衰减低音和随连锁升高的音符。 */
export function playHit(depth: number, beam: boolean, count: number): void {
  if (!context || !enabled || context.state !== "running") return;
  const ctx = context;
  const start = ctx.currentTime;
  const duration = beam ? .28 : .12;
  const buffer = ctx.createBuffer(1,Math.ceil(ctx.sampleRate * duration),ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i=0;i<data.length;i++) data[i] = (Math.random()*2-1) * (1-i/data.length)**2;
  const source = ctx.createBufferSource();source.buffer = buffer;
  const filter = ctx.createBiquadFilter();filter.type = "lowpass";filter.frequency.value = beam ? 1350 : 2450;
  const gain = ctx.createGain();gain.gain.value = Math.min(.14,.043+count*.009);
  source.connect(filter).connect(gain).connect(ctx.destination);source.start();
  const note = ctx.createOscillator(), volume = ctx.createGain();
  note.type = depth > 1 ? "triangle" : "sine";
  const pitch = depth > 1 ? 196 * 2**(Math.min(depth-2,6)*3/12) : beam ? 83 : 143;
  note.frequency.setValueAtTime(pitch,start);note.frequency.exponentialRampToValueAtTime(depth > 1 ? pitch : pitch*.48,start+.1);
  volume.gain.setValueAtTime(.09,start);volume.gain.exponentialRampToValueAtTime(.001,start+.18);
  note.connect(volume).connect(ctx.destination);note.start();note.stop(start+.2);
}
/** 石膏碎裂的低频顿击与两次短促的高频碰撞，音量随连裂波次衰减。 */
export function playFracture(depth:number,count:number):void {
  playHit(depth,depth===1,count*2);
  if(!context||!enabled||context.state!=="running")return;
  const ctx=context,now=ctx.currentTime,amp=depth===1?.16:.075;
  for(const [delay,frequency,length,gain] of [[0,104,.21,amp],[.037,1520,.057,amp*.27],[.104,960,.075,amp*.17]]){
    const note=ctx.createOscillator(),envelope=ctx.createGain();note.type=frequency>200?"triangle":"sine";
    const t=now+delay;note.frequency.setValueAtTime(frequency,t);note.frequency.exponentialRampToValueAtTime(frequency*(delay?.72:.34),t+length);
    envelope.gain.setValueAtTime(.0001,t);envelope.gain.exponentialRampToValueAtTime(gain,t+.004);
    envelope.gain.exponentialRampToValueAtTime(.0001,t+length);note.connect(envelope).connect(ctx.destination);note.start(t);note.stop(t+length+.01);
  }
}

/** 根据距空腔的层数合成短实音或衰减的空鸣，听感与纸上波形对应。 */
export function playEcho(distance:number):void {
  if(!enabled||!context||context.state!=="running")return;
  const ctx=context,now=ctx.currentTime;
  const length=.12+(3-distance)*.19;
  for(const [ratio,gain] of [[1,.15],[1.51,.065],[2.23,.035]]){
    const oscillator=ctx.createOscillator(),volume=ctx.createGain();oscillator.type="sine";
    oscillator.frequency.value=(189+distance*83)*ratio;
    volume.gain.setValueAtTime(.0001,now);volume.gain.exponentialRampToValueAtTime(gain,now+.009);
    volume.gain.exponentialRampToValueAtTime(.0001,now+length);
    oscillator.connect(volume);volume.connect(ctx.destination);oscillator.start(now);oscillator.stop(now+length+.015);
  }
}
