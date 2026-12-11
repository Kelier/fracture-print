import {makeLayout,decodeScan,strikeWaves,splinters} from "../src/sculpt/fracture";
import nefertiti from "../src/sculpt/models/nefertiti";
import lincoln from "../src/sculpt/models/lincoln";

test.each([nefertiti,lincoln].map((data,i)=>({data,id:i})))("扫描件 $id 的所有外表面只归属于一块，二次击碎仍守恒",({data})=>{
  const scan=decodeScan(data),layout=makeLayout(scan,12345,68);
  const ids=layout.islands.flatMap(s=>s.faces);
  expect(new Set(ids).size).toBe(scan.areas.length);expect(ids.length).toBe(scan.areas.length);
  const sample=layout.islands[8];const chips=splinters(layout,sample.id,sample.center,797);
  expect(chips.length).toBeGreaterThan(1);
  expect(chips.reduce((sum,c)=>sum+c.geometry.outerFaces,0)).toBe(sample.faces.length);
  expect(chips.every(c=>c.geometry.faces.length>c.geometry.outerFaces*3)).toBe(true);
});
test("原裂面可复现，重新取模改变三维分区，切换网版会改变连裂",()=>{
  const scan=decodeScan(nefertiti),a=makeLayout(scan,650,43),b=makeLayout(scan,650,43),c=makeLayout(scan,866,43);
  expect(a.islands[0].faces).toEqual(b.islands[0].faces);expect(a.islands[0].faces).not.toEqual(c.islands[0].faces);
  const alive=new Set(a.islands.map(s=>s.id));
  expect(a.islands.some(s=>strikeWaves(a,alive,s.id,s.center,0).flat().length!==strikeWaves(a,alive,s.id,s.center,1).flat().length)).toBe(true);
});
