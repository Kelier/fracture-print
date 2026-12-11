import { EDITIONS } from "../src/sculpt/editions";
import { bestPossible, comparePrints, cutWaves, imprint, makePlate } from "../src/sculpt/plate";
import { decodeScan, makeLayout } from "../src/sculpt/fracture";
import nefertiti from "../src/sculpt/models/nefertiti";
import lincoln from "../src/sculpt/models/lincoln";

const SCANS = {nefertiti:decodeScan(nefertiti),lincoln:decodeScan(lincoln)};

test("套印以共有墨点除以并集，多留与误削分别扣分",()=>{
  const target=Uint8Array.from([1,1,1,0,0]);
  const result=comparePrints(Uint8Array.from([0,1,1,1,0]),target);
  expect(result).toEqual({kept:2,extra:1,lost:1,percent:50});
  expect(bestPossible(result)).toBe(66);
  expect(comparePrints(target,target).percent).toBe(100);
  expect(comparePrints(new Uint8Array(5),target).percent).toBe(0);
});

test("校样的分数只取实际着墨点，同一投影线上必须前后敲穿",()=>{
  const plate={dots:Uint8Array.from([1,1,0]),owners:[[3,5],[3],[5]],yaw:0,pitch:0};
  expect([...imprint(plate,new Set([3,5]))]).toEqual([1,1,0]);
  expect([...imprint(plate,new Set([5]))]).toEqual([1,0,0]);
});

test("八关逐步收紧误差与锤数，第六关开始验收两面",()=>{
  expect(EDITIONS).toHaveLength(8);
  expect(EDITIONS.map(e=>e.angles.length)).toEqual([1,1,1,1,1,2,2,2]);
  for(let i=1;i<EDITIONS.length;i++){
    expect(EDITIONS[i].moves).toBeLessThanOrEqual(EDITIONS[i-1].moves);
    expect(EDITIONS[i].goal).toBeGreaterThanOrEqual(EDITIONS[i-1].goal);
  }
});

test.each(EDITIONS)("$title 的标准落点可从展台拾取，所有目标印面可达满分",edition=>{
  const layout=makeLayout(SCANS[edition.model],edition.seed,edition.pieces);
  const alive=new Set(layout.islands.map(island=>island.id));
  const plates=edition.angles.map(yaw=>makePlate(layout,yaw,edition.matrix));
  expect(edition.cuts.length).toBeLessThanOrEqual(edition.moves);
  for(const [id,tool] of edition.cuts){
    const visible=plates[0].owners.filter(row=>row.find(i=>alive.has(i))===id);
    expect(visible.length).toBeGreaterThan(20);
    expect(cutWaves(layout,alive,id,2)).toEqual([[id]]);
    const waves=cutWaves(layout,alive,id,tool);
    expect(waves.flat().length).toBeGreaterThan(0);
    for(const piece of waves.flat())expect(alive.delete(piece)).toBe(true);
    expect(cutWaves(layout,alive,id,tool)).toEqual([]);
  }
  for(const plate of plates){
    const target=imprint(plate,alive);
    expect(comparePrints(plate.dots,target).percent).toBeLessThan(edition.goal-8);
    expect(comparePrints(target,target).percent).toBe(100);
  }
});

test("同一件雕像更换网版会改变进入评分的墨点集合",()=>{
  const e=EDITIONS[0],layout=makeLayout(SCANS[e.model],e.seed,e.pieces);
  const a=makePlate(layout,e.angles[0],"bayer4"),b=makePlate(layout,e.angles[0],"blue-noise");
  let different=0;for(let k=0;k<a.dots.length;k++)if(a.dots[k]!==b.dots[k])different++;
  expect(different).toBeGreaterThan(300);
});
