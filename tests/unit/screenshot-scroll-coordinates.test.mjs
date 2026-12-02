import test from "node:test";
import assert from "node:assert/strict";
import {scaleAnnotations,positionAnnotations} from "../../src/features/screenshot/scroll/scaleAnnotations.ts";
test("long capture transfers existing geometry, fonts and mosaic grain at independent display scales",()=>{
  const source=[{kind:"rect",from:{x:10,y:20},to:{x:80,y:60},width:3,color:"#f00",filled:true},
    {kind:"text",at:{x:3,y:4},size:20,w:100,h:30,font:"Microsoft YaHei",text:"示例",italic:true,color:"#111"},
    {kind:"mosaic",from:{x:1,y:2},to:{x:20,y:30},size:12}];
  for(const scale of [1,1.25,1.5,1.75,2,2.5,3]){
    const result=scaleAnnotations(source,scale,scale+0.001);
    assert.equal(result[0].from.x,10*scale);assert.equal(result[0].from.y,20*(scale+0.001));
    assert.equal(result[0].width,3*scale);assert.equal(result[1].size,20*(scale+0.001));
    assert.equal(result[1].italic,true);assert.equal(result[2].size,12*scale);
  }
  assert.deepEqual(source[0].from,{x:10,y:20});
});
test("prepending content keeps original redaction on its source and fixed bands at the edges",()=>{
  const source=[{kind:"mosaic",from:{x:5,y:200},to:{x:60,y:240},size:12},
    {kind:"text",at:{x:3,y:10},text:"header",size:16,font:"Arial",color:"#111"},
    {kind:"text",at:{x:3,y:480},text:"footer",size:16,font:"Arial",color:"#111"}];
  const mapped=positionAnnotations(source,500,1000,200,30,30);
  assert.equal(mapped[0].from.y,400);assert.equal(mapped[0].to.y,440);
  assert.equal(mapped[1].at.y,10);assert.equal(mapped[2].at.y,980);
  assert.equal(source[0].from.y,200);
});
test("redaction follows a fixed pane's bottom content after background is inserted",()=>{
  const mark={kind:"mosaic",from:{x:5,y:300},to:{x:60,y:350},size:12};
  const [fixed]=positionAnnotations([mark],500,1500,0,30,30,{left:100,right:400});
  assert.equal(fixed.from.y,1300);assert.equal(fixed.to.y,1350);
  const [moving]=positionAnnotations([{...mark,from:{x:150,y:300},to:{x:200,y:350}}],500,1500,100,30,30,{left:100,right:400});
  assert.equal(moving.from.y,400);assert.equal(moving.to.y,450);
});
