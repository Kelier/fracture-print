import { comparePrints } from "../src/sculpt/plate";
import { BIRD_PLAN, birdPrint, registerPoint } from "../src/workshop/paper";
import { projectPieces, solidPrint, stampShape, workpiece } from "../src/workshop/pieces";
import { echoDistance, INK_STOCK, inkPrint, inkScores, newSession, pinResult, propagate, TARGET_LAMP } from "../src/workshop/rules";

/** 只按实际落纸的网点比较，不读取题目或石片编号。 */
function match(actual:Uint8Array, expected:Uint8Array):number{
  return comparePrints(actual,expected).percent;
}

test("止裂钉封路后同一记敲击只卸冠石，封错旁路会伤眉",()=>{
  expect(propagate(0,[4,5])).toEqual([[0],[1,2],[3]]);
  expect(pinResult(propagate(0,[4,5]).flat()).won).toBe(true);
  for(const pins of [[],[4],[0,1],[1,5]]){
    expect(pinResult(propagate(0,pins).flat()).won).toBe(false);
  }
});

test("石片由扫描面的真实投影生成，转向和翻面都改变鸟印",()=>{
  const piece=workpiece("stamp",[]),plate=projectPieces(piece);
  const shapes=piece.parts.map(p=>stampShape(plate,p.id));
  const expected=birdPrint(shapes,BIRD_PLAN);
  for(const wing of shapes.slice(0,2))expect(Array.from(wing.mask)).toContain(1);
  expect(match(birdPrint(shapes,[]),expected)).toBeLessThan(93);
  expect(match(birdPrint(shapes,BIRD_PLAN.map(t=>({...t,turn:0}))),expected)).toBeLessThan(93);
  expect(match(birdPrint(shapes,BIRD_PLAN.map(t=>({...t,flip:!t.flip}))),expected)).toBeLessThan(93);
  expect(match(birdPrint(shapes,[...BIRD_PLAN].reverse()),expected)).toBe(100);
  expect(registerPoint(40,39)).toEqual([38,40]);
  expect(registerPoint(52,55)).toEqual([52,55]);
  const intact=solidPrint(plate,[],true),carved=solidPrint(plate,[0,1],true);
  expect(match(intact,carved)).toBeLessThan(97);
});

test("钥匙影子同时取决于灯位和留下的立体石片",()=>{
  const piece=workpiece("shadow",[]),angle=TARGET_LAMP*Math.PI/180;
  const plate=projectPieces(piece,angle,0),target=solidPrint(plate,[0,1,2]);
  expect(match(solidPrint(plate,[]),target)).toBeLessThan(95);
  expect(match(solidPrint(plate,[1,2,3]),target)).toBeLessThan(95);
  expect(match(solidPrint(projectPieces(piece,-angle,0),[0,1,2]),target)).toBeLessThan(95);
  expect(match(solidPrint(plate,[2,0,1]),target)).toBe(100);
});

test("听石可在探测预算内凭两次可见回声唯一定位每一种空腔",()=>{
  const clues=new Set<string>();
  for(let hollow=0;hollow<6;hollow++){
    const a=echoDistance(0,hollow),c=echoDistance(2,hollow);
    clues.add([a,c].join("/"));expect(echoDistance(hollow,hollow)).toBe(0);
  }
  expect(clues.size).toBe(6);
});

test("深浅版在不同墨量下显影，四刀修平后两张版同时过线",()=>{
  const shallow=inkPrint(INK_STOCK,0),deep=inkPrint(INK_STOCK,100);
  expect(deep.reduce((a,b)=>a+b,0)).toBeGreaterThan(shallow.reduce((a,b)=>a+b,0));
  expect(inkScores(INK_STOCK)).toEqual([100,100]);
  expect(Math.min(...inkScores([0,4,0,0,0,0]))).toBeLessThan(95);
  const first=newSession("ink"),second=newSession("ink");
  first.cuts[0]++;expect(second.cuts).toEqual([0,0,0,0,0,0]);
});
