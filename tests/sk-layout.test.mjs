import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({resolve(name, ctx, next) {
  return name === "noname" ? {url:"data:text/javascript,export const lib={},game={},_status={}",shortCircuit:true} : next(name, ctx);
}});
const { LayaSkInstance } = await import("../src/animation/LayaSkPlayer.js");

function fixture() {
  const view = {left:80,top:50,width:320,height:220};
  const canvas = {width:1600,height:1200, getAttribute(name){return this[name]}, getBoundingClientRect:()=>view};
  const armature = {scale(x,y){this.scaling=[x,y]},pos(x,y){this.position=[x,y]}};
  const record = Object.assign(Object.create(LayaSkInstance.prototype), {
    player:{canvas,stage:{designWidth:640, designHeight:440}}, armature, scale:1, offset:{x:0,y:0},
  });
  return {record,armature};
}

test("fixed SK uses logical stage units, not the stale or retina backing-store size", () => {
  const {record,armature}=fixture();
  record.setPosition(60,45);
  assert.deepEqual(armature.position,[120,90]);
  assert.deepEqual(armature.scaling,[2,2]);
});

test("an anchored SK uses the presented canvas origin and preserves screen-space drag offsets", () => {
  const {record,armature}=fixture();
  record.referenceElement={isConnected:true,getBoundingClientRect:()=>({left:122,top:94,width:86,height:62})};
  record.offset={x:11,y:-7};
  record.updatePosition();
  assert.deepEqual(armature.position,[(122+43-80+11)*2,(94+31-50-7)*2]);
  assert.equal(armature.visible,true);
  record.referenceElement.isConnected=false;
  record.updatePosition();
  assert.equal(armature.visible,false);
});
