import type { DitherMatrix } from "../vendor/matrices";
import type { ModelKey } from "./fracture";
import type { Tool } from "./plate";

export interface Edition {
  title: string;
  brief: string;
  model: ModelKey;
  seed: number;
  pieces: number;
  angles: number[];
  matrix: DitherMatrix;
  moves: number;
  goal: number;
  cuts: [number,Tool][];
}
export const EDITIONS: Edition[] = [
  {title:"削冠",brief:"照着纸样削去冠缘，留下完整的脸。",model:"nefertiti",seed:3971,pieces:66,angles:[-.60],matrix:"bayer4",moves:8,goal:87,cuts:[[23,0],[22,0],[51,0]]},
  {title:"半面",brief:"沿纸样的左缘和下颌落凿，留住另一半脸。",model:"lincoln",seed:893,pieces:70,angles:[-.28],matrix:"bayer4",moves:8,goal:89,cuts:[[6,1],[16,1],[55,0]]},
  {title:"断肩",brief:"从两肩向内收。靠近细颈时，点凿只取一块。",model:"nefertiti",seed:551,pieces:76,angles:[.64],matrix:"bayer8",moves:7,goal:93,cuts:[[1,0],[38,0],[22,1]]},
  {title:"残月",brief:"从额角一直修到下颌，保住弯月内侧的墨线。",model:"lincoln",seed:44219,pieces:82,angles:[-.84],matrix:"bayer8",moves:7,goal:94,cuts:[[4,1],[50,1],[9,1],[27,0]]},
  {title:"斜印",brief:"从冠边到肩头，沿着斜向的橙点逐段削薄。",model:"nefertiti",seed:9208,pieces:86,angles:[-.6],matrix:"blue-noise",moves:6,goal:95,cuts:[[15,0],[31,0],[42,0],[66,1],[48,0]]},
  {title:"两面",brief:"同一处面颊会印在两张纸上。落锤前，先换面看看。",model:"lincoln",seed:1997,pieces:88,angles:[-.28,1.13],matrix:"bayer8",moves:6,goal:95,cuts:[[82,0],[34,0],[72,1],[18,0],[75,0]]},
  {title:"窄桥",brief:"盯住颈侧最窄的墨线，再从另一面确认该留哪块石。",model:"nefertiti",seed:8731,pieces:94,angles:[.35,-1.19],matrix:"blue-noise",moves:6,goal:97,cuts:[[65,0],[76,1],[80,0],[36,0],[33,1]]},
  {title:"余像",brief:"额顶和下颌各留一线。每次连裂前，核对两张纸样。",model:"lincoln",seed:7219,pieces:100,angles:[-.58,1.15],matrix:"blue-noise",moves:6,goal:98,cuts:[[81,0],[1,1],[39,1],[79,0],[46,1],[76,1]]}
];
