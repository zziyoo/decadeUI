
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, existsSync } from "node:fs";
import { registerHooks } from "node:module";

registerHooks({
	resolve(name, context, next) {
		if (name !== "noname") return next(name, context);
		return { url: "data:text/javascript,export const lib={config:{}},game={},ui={},get={},ai={},_status={}", shortCircuit: true };
	}
});
globalThis.window = globalThis; globalThis.self = globalThis;
globalThis.decadeUIPath = "/";
globalThis.decadeUI = { config:{dynamicSkin:true}, bodySensor:{addListener(){}}, CUR_DYNAMIC:0, MAX_DYNAMIC:5, dynamicSkin:{hero:{first:{name:"same"},second:{name:"other"}}} };
class Box {
	constructor(){this.children=[];this.classList=new Set();this.style={removeProperty(){}};}
	appendChild(node){node.remove();this.children.push(node);node.parentNode=this;}
	remove(){if(this.parentNode){this.parentNode.children=this.parentNode.children.filter(x=>x!==this);this.parentNode=null;}}
}
Box.prototype.classList = undefined;
const { DynamicPlayer, AnimationPlayerPool } = await import("../src/animation/index.js");
const { playerPlayDynamic, playerStopDynamic, playerApplyDynamicSkin } = await import("../src/overrides/player/dynamic-skin.js");
function player(){
	const p=new Box(), classes=p.classList;
	p.classList={add:k=>classes.add(k),remove:(...k)=>k.forEach(v=>classes.delete(v)),contains:k=>classes.has(k)};
	return Object.assign(p,{name1:"hero", $dynamicWrap:new Box(), playDynamic:playerPlayDynamic,stopDynamic:playerStopDynamic});
}
function useRenderer(t){
	t.mock.method(DynamicPlayer.prototype,"_initMainThreadRenderer",function(){
		this.canvas=new Box();
		const active=new Map();
		this.renderer={hasSpine:()=>true,playSpine(sprite){active.set(sprite.id,sprite);return {fadeTo(){}};},stopSpine(sprite){active.delete(sprite.id);},stopSpineAll(){active.clear();},active};
	});
	decadeUI.CUR_DYNAMIC=0;
}
test("independent portrait renderers don't share players or canvases; same-skin swap, stop and replay", t=>{
	useRenderer(t);
	const a=player(),b=player();
	a.playDynamic("same"); b.playDynamic("same");
	assert.notEqual(a.dynamic.renderer,b.dynamic.renderer);
	assert.notEqual(a.dynamic.canvas,b.dynamic.canvas);
	assert.equal(a.dynamic.canvas.parentNode,a.$dynamicWrap);
	assert.equal(b.dynamic.canvas.parentNode,b.$dynamicWrap);
	a.playDynamic("other");
	assert.equal(a.dynamic.primary.name,"other");
	assert.equal(b.dynamic.primary.name,"same");
	a.stopDynamic();
	assert.equal(a.$dynamicWrap.parentNode,null);
	assert.equal(b.$dynamicWrap.parentNode,b);
	a.playDynamic("same");
	assert.equal(a.dynamic.canvas.parentNode,a.$dynamicWrap);
	assert.equal(a.dynamic.renderer.active.size,1);
});
test("native double-avatar slot and player-count are independent; stopping both slots counts once",t=>{
	useRenderer(t);
	const a=player(),b=player();
	a.doubleAvatar=true;a.name2="hero";
	playerApplyDynamicSkin.call(a);
	playerApplyDynamicSkin.call(b);
	assert.equal(decadeUI.CUR_DYNAMIC,2);
	assert.equal(a.dynamic.primary.name,"same");
	assert.equal(a.dynamic.deputy.name,"same");
	a.playDynamic("other",true);
	assert.equal(a.dynamic.primary.name,"same");
	assert.equal(a.dynamic.deputy.name,"other");
	a.stopDynamic(true,false);
	assert.equal(a.classList.contains("d-skin"),false);
	assert.equal(a.classList.contains("d-skin2"),true);
	assert.equal(decadeUI.CUR_DYNAMIC,2);
	a.stopDynamic(true,true);
	assert.equal(a.classList.contains("d-skin2"),false);
	assert.equal(decadeUI.CUR_DYNAMIC,1);
	a.stopDynamic();
	assert.equal(decadeUI.CUR_DYNAMIC,1);
	b.stopDynamic();
	assert.equal(decadeUI.CUR_DYNAMIC,0);
});
test("legacy animation topology does not export new shared classes or runtime-dependent tools",()=>{
	const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
	const animation=read("src/animation/gameIntegration.js");
	assert.match(animation,/new AnimationPlayer\(decadeUIPath \+ "assets\/animation\/", document.body, "decadeUI-canvas"\)/);
	assert.match(animation,/new AnimationPlayerPool\(4,/);
	for(const p of ["SharedAnimationPlayer.js","SharedDynamicPlayer.js","SpineRenderer.js","LayaSkPlayer.js"]) assert.equal(existsSync(new URL("../src/animation/"+p,import.meta.url)),false,p);
	const config=read("src/config/config-window.js");
	assert.doesNotMatch(config,/key: "(?:dynamicBackground|dynamicSkinZoomCompat|showSpinePreviewMenu)"/);
	const pool=read("src/animation/AnimationPlayerPool.js");
	assert.match(pool,/Array.from\(\{ length: size \|\| 1 \}, \(\) => new AnimationPlayer/);
});
