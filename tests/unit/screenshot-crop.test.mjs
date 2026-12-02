import test from "node:test";
import assert from "node:assert/strict";
import {cropBetween,cropNodes,cropHit,transformCrop} from "../../src/features/screenshot/scroll/cropGeometry.ts";
const bounds={x:0,y:0,width:740,height:1679};
test("crop has eight hit targets and moving retains its dimensions within the full image",()=>{
  const crop=cropBetween({x:500,y:500},{x:100,y:120});
  assert.deepEqual(crop,{x:100,y:120,width:400,height:380});assert.equal(cropNodes(crop).length,8);
  assert.equal(cropHit(crop,{x:300,y:300},10),"move");assert.equal(cropHit(crop,{x:500,y:500},10),"se");
  assert.deepEqual(transformCrop(crop,"move",40,20,bounds),{x:140,y:140,width:400,height:380});
  assert.deepEqual(transformCrop(crop,"move",10000,10000,bounds),{x:340,y:1299,width:400,height:380});
});
test("crop resizes each edge without leaving image bounds or flipping",()=>{
  const crop={x:140,y:140,width:400,height:380};
  assert.deepEqual(transformCrop(crop,"se",80,60,bounds),{x:140,y:140,width:480,height:440});
    for(const {key} of cropNodes(crop)){
      const changed=transformCrop(crop,key,-10000,10000,bounds);
      assert.ok(changed.x>=0&&changed.y>=0&&changed.x+changed.width<=bounds.width&&changed.y+changed.height<=bounds.height);
      assert.ok(changed.width>=1&&changed.height>=1);
    }
});
