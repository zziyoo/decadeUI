import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
registerHooks({resolve(name, context, next){if(name==='noname')return {url:'data:text/javascript,export const lib={config:{},assetURL:""},game={},_status={}',shortCircuit:true};return next(name,context);}});
const {lib,game}=await import('noname');
const {applyOutcropAvatar,clearOutcropCache}=await import('../src/ui/outcropAvatar.js');
const images=[];
globalThis.Image=class {set src(url){this.url=url;images.push(this);}};
function avatar(){const classes=new Set(['avatar','has-outcrop']);return {classList:{contains:k=>classes.has(k),add:k=>classes.add(k),remove:k=>classes.delete(k)},style:{backgroundImage:'url("selected.jpg")',setProperty(k,v){this.backgroundImage=v}},parentElement:{classList:{contains:()=>false}}};}
test('千幻已选非原画时，不以角色默认露头图覆盖选择',async()=>{
 clearOutcropCache();images.length=0;game.qhly_getSkin=()=> 'selected.jpg';
 const node=avatar();
 const promise=applyOutcropAvatar('hero',node,'shousha');
 for(const img of images) img.onload();
 assert.equal(await promise,false);
 assert.equal(node.style.backgroundImage,'url("selected.jpg")');
});
test('原画露头图加载期间换了千幻皮肤，迟到结果不能覆盖',async()=>{
 clearOutcropCache();images.length=0;let selected=null;game.qhly_getSkin=()=>selected;
 const node=avatar();node.style.backgroundImage='url("original.jpg")';
 const promise=applyOutcropAvatar('hero',node,'shousha');
 assert.equal(images.length,1);
 selected='selected.jpg';node.style.backgroundImage='url("selected.jpg")';images[0].onload();
 assert.equal(await promise,false);
 assert.equal(node.style.backgroundImage,'url("selected.jpg")');
});
test('未选其他皮肤时仍正常使用默认露头图', async()=>{
 clearOutcropCache();images.length=0;game.qhly_getSkin=()=>null;
 const node=avatar();const promise=applyOutcropAvatar('hero',node,'shousha');
 images[0].onload();
 assert.equal(await promise,true);
 assert.match(node.style.backgroundImage,/ssloutou\/hero.jpg/);
});
test('加载期间武将变暗将，迟到原画露头不能覆盖隐藏状态',async()=>{
 clearOutcropCache();images.length=0;game.qhly_getSkin=()=>null;
 let unseen=false;
 const node=avatar();node.parentElement.classList.contains=k=>unseen&&k==='unseen';
 node.style.backgroundImage='url("safe.jpg")';
 const promise=applyOutcropAvatar('hero',node,'shousha');
 unseen=true;images[0].onload();
 assert.equal(await promise,false);
 assert.equal(node.style.backgroundImage,'url("safe.jpg")');
});
