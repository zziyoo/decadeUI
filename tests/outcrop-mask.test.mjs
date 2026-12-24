import assert from 'node:assert/strict';
import test from 'node:test';
import {SpineMask} from '../src/animation/SpineMask.js';
test('手杀普通动皮的遮罩覆盖完整实际容器，不再重复扣除顶部8%',()=>{
 for(const type of ['pe','bg']){
  const mask=SpineMask.fromLegacyDrawMask([0,0,120,180],type,false,'off');
  assert.equal(mask.y,0);
  assert.equal(mask.height,180);
 }
});
test('手杀露头启用时，人物和背景仍使用同一顶部圆弧',()=>{
 for(const type of ['pe','bg']){
  const mask=SpineMask.fromLegacyDrawMask([0,12,120,180],type,true,'off');
  assert.equal(mask.type,'lutou');assert.equal(mask.y,12);
  assert.equal(mask.height,180);assert.equal(mask.style,'off');
 }
});
