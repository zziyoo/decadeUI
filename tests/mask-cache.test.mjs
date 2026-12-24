import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
registerHooks({resolve(name, context, next) {
  if (name === 'noname') return {url: 'data:text/javascript,export const game={},get={}', shortCircuit: true};
  return next(name, context);
}});
const {SpineRenderer} = await import('../src/animation/SpineRenderer.js');
let created = 0;
const ctx = {save(){},translate(){},scale(){},fill(){},restore(){}};
globalThis.document = {createElement(){created++;return {getContext(){return ctx;}};}};
const gl = new Proxy({uploads:0,deleted:0,createTexture(){return {};},deleteTexture(){this.deleted++;},texImage2D(){this.uploads++;},createBuffer(){return {};},getAttribLocation(){return 0;},getUniformLocation(){return {};}},
 {get(target,key){return key in target ? target[key] : (()=>{});}});
function renderer(){
 return Object.assign(Object.create(SpineRenderer.prototype),{_frameEffectiveDpr:1,_buildMaskPath(){return {};},_maskProgram:{},canvas:{width:1000,height:800},gl,_imageTextures:new Map()});
}
test('alternating stable shapes reuse both raster and GPU uploads across frames',()=>{
 const r=renderer();created=0;gl.uploads=0;
 const masks=[{type:'roundRect',width:100,height:150,radius:5},{type:'roundRect',width:120,height:180,radius:8}];
 for(let i=0;i<60;i++) for(const m of masks){
  const canvas=r._renderMaskToCanvas(m,m.width,m.height);
  r._drawMaskTextureToStencil(gl,canvas,{renderClip:{x:0,y:0,width:m.width,height:m.height}});
 }
 assert.equal(created,2);
 assert.equal(gl.uploads,2);
});
test('effective DPR is part of the mask cache identity',()=>{
 const r=renderer(),m={type:'roundRect',width:100,height:150,radius:5};
 const a=r._renderMaskToCanvas(m,100,150);r._frameEffectiveDpr=2;
 assert.notEqual(r._renderMaskToCanvas(m,100,150),a);
});
test('context recovery clears cached GPU resources without dropping reusable raster',()=>{
 const r=renderer(),m={type:'roundRect',width:100,height:150,radius:5};
 gl.uploads=0; const canvas=r._renderMaskToCanvas(m,100,150),node={renderClip:{x:0,y:0,width:100,height:150}};
 r._drawMaskTextureToStencil(gl,canvas,node);r._resetCustomGLResources();r._maskProgram={};
 r._drawMaskTextureToStencil(gl,r._renderMaskToCanvas(m,100,150),node);
 assert.equal(gl.uploads,2);
});
test('bounded mask cache releases evicted texture',()=>{
 const r=renderer();gl.deleted=0;
 for(let i=0;i<40;i++){
  const m={type:'roundRect',width:100,height:150,radius:i};
  const canvas=r._renderMaskToCanvas(m,100,150);
  r._drawMaskTextureToStencil(gl,canvas,{renderClip:{x:0,y:0,width:100,height:150}});
 }
 assert.equal(gl.deleted,24);
 assert.equal(r._maskTextures.size,16);
 assert.equal(r._maskCanvasCache.size,16);
});

test('same shader location is resolved once instead of synchronously querying GPU per mask per frame',()=>{
 const r=renderer(),m={type:'roundRect',width:100,height:150,radius:5};
 let attr=0, uni=0;
 const a=gl.getAttribLocation,u=gl.getUniformLocation;
 gl.getAttribLocation=()=>{attr++;return 0};gl.getUniformLocation=()=>{uni++;return {}};
 try{
  const c=r._renderMaskToCanvas(m,100,150);
  for(let i=0;i<60;i++)r._drawMaskTextureToStencil(gl,c,{renderClip:{x:0,y:0,width:100,height:150}});
  assert.equal(attr,2);assert.equal(uni,1);
 }finally{gl.getAttribLocation=a;gl.getUniformLocation=u;}
});
