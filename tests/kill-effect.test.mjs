import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
registerHooks({
	resolve(name, context, next) {
		if (name !== "noname") return next(name, context);
		return { url: "data:text/javascript,export const lib={},game={},ui={},get={},ai={},_status={}", shortCircuit: true };
	},
});
const { game, ui, get } = await import("noname");
const { playKillEffect } = await import("../src/effects/kill.js");
const { CONFIG } = await import("../src/effects/config.js");

class Element {
	constructor(className) { this.className=className; }
	children=[];
	style={};
	classList={add:()=>{}};
	parentNode=null;
	get isConnected(){return this===ui.window || !!this.parentNode?.isConnected;}
	appendChild(child) {
		if(child.parentNode) child.parentNode.children.splice(child.parentNode.children.indexOf(child),1);
		this.children.push(child);child.parentNode=this;
	}
	close(ms){setTimeout(()=>{this.parentNode.children.splice(this.parentNode.children.indexOf(this),1);this.parentNode=null;},ms);}
}
function fixture(t,playSpine,gl=true) {
	t.mock.timers.enable({apis:["setTimeout"]});
	ui.window=new Element("window");ui.window.offsetHeight=720;ui.refresh=()=>{};
	game.playAudio=()=>{};
	get.itemtype=p=>p?.isPlayer?"player":null;
	const player=()=>({isPlayer:true,isUnseen:()=>false,node:{avatar:{style:{backgroundImage:"url(test)"}}}});
	const canvas={width:2560,height:1440,style:{zIndex:"12"}};
	const stopped=[];
	globalThis.decadeUI={
		extensionName:"test",delay:()=>{},getRandom:()=>1,
		dialog:{create(name,parent){const el=new Element(name);parent?.appendChild(el);return el}},
		animation:{gl:gl?{}:null,renderer:{},canvas,getSpineBounds:()=>null,playSpine,stopSpine:h=>stopped.push(h)},
	};
	return {source:player(),target:player(),canvas,stopped};
}
test("冷缓存也播放 Spine；布局比例 1.2 不再受 backing DPR 和页面缩放重复影响",t=>{
	let sprite;
	const handle={id:1};
	const {source,target,canvas,stopped}=fixture(t,s=>{sprite=s;return handle});
	playKillEffect(source,target);
	const effect=ui.window.children[0];
	assert.equal(effect.children.some(c=>c.className==="li-big"),false);
	assert.equal(sprite.name,"effect_jisha1");
	assert.equal(effect.style.zIndex,11);
	for(const width of [1280,960]){
		const node={_containerRect:{width,height:720},bounds:{size:{x:1000,y:500}},_scaleWithDocumentZoom:true};
		sprite.onready(node);
		assert.equal(node.scale,width/1000*CONFIG.KILL_SCALE);
		assert.equal(node.scaleX,node.scale);
		assert.equal(node.scaleY,node.scale);
		assert.equal(node._scaleWithDocumentZoom,false);
	}
	assert.equal(canvas.style.zIndex,"12");
	t.mock.timers.tick(CONFIG.KILL_CLOSE);
	assert.deepEqual(stopped,[handle]);
	assert.equal(ui.window.children.length,0);
});
test("只有实际播放失败才降级；重复报错和关闭后的报错不追加特效",t=>{
	let sprite;const {source,target}=fixture(t,s=>{sprite=s;return {id:1}});
	playKillEffect(source,target);
	const effect=ui.window.children[0];
	sprite.onerror(new Error("加载失败"));sprite.onerror(new Error("重复"));
	assert.equal(effect.children.filter(c=>c.className==="li-big").length,1);
	t.mock.timers.tick(CONFIG.KILL_CLOSE);
	sprite.onerror(new Error("关闭后"));
	assert.equal(ui.window.children.length,0);
});
test("无 WebGL 时只创建一次 DOM 降级效果",t=>{
	let plays=0;const {source,target}=fixture(t,()=>{plays++;return {id:1}},false);
	playKillEffect(source,target);
	assert.equal(plays,0);
	assert.equal(ui.window.children[0].children.filter(c=>c.className==="li-big").length,1);
	t.mock.timers.tick(CONFIG.KILL_CLOSE);
	assert.equal(ui.window.children.length,0);
});
