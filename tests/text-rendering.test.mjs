import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {registerHooks} from "node:module";
import test from "node:test";

const root=new URL("../",import.meta.url);
const read=p=>readFileSync(new URL(p,root),"utf8");
const strip=s=>s.replace(/\/\*[\s\S]*?\*\//g,"");
function block(css,selector){
	return strip(css).split("}").map(rule=>rule.split("{")).find(([head,body])=>body&&head.trim().split(",").some(s=>s.trim()===selector))?.[1]??"";
}
test("手杀技能弹字使用原白色且无描边，填色不依赖背景裁剪",()=>{
	const css=read("src/styles/player2.css");
	const popup=block(css,"#arena > .damage.skill-popup");
	assert.match(popup,/margin-top:\s*-9px/);
	assert.match(popup,/margin-left:\s*3px/);
	assert.match(popup,/font-size:\s*25px/);
	assert.match(popup,/font-family:\s*"HYZLSJ"/);
	assert.match(popup,/-webkit-text-stroke:\s*0(?:px)?(?:\s+transparent)?/);
	assert.match(popup,/-webkit-text-fill-color:\s*currentColor/);
	assert.match(popup,/color:\s*#ffffff/);
});
test("所有实际文字颜色避免 background-clip:text，不修改图像按钮的隐藏占位文字",()=>{
	for(const dir of ["src/styles","ui/styles"]){
		for(const file of readdirSync(new URL(dir+"/",root),{recursive:true})){
			if(!file.endsWith(".css"))continue;
			assert.doesNotMatch(strip(read(dir+"/"+file)),/background-clip\s*:\s*text\b/i,dir+"/"+file);
		}
	}
	assert.match(read("ui/styles/lbtn/shousha.css"),/-webkit-text-fill-color:\s*transparent/);
});
registerHooks({
	resolve(name,context,next) {
		if(name!=="noname")return next(name,context);
		return {url:"data:text/javascript,export const lib={config:{}},game={},ui={},get={},ai={},_status={}",shortCircuit:true};
	}
});
const {lib,game}=await import("noname");
const {animateSkill}=await import("../src/skills/animate.js");
test("开战冷缓存仍播放，视觉尺寸不叠加文档缩放，手杀和十周年倍率不变",async()=>{
	for(const [style,name,factor] of [["off","effect_youxikaishi_shousha",1.5],["on","effect_youxikaishi",0.76]]){
		lib.config.extension_十周年UI_newDecadeStyle=style;
		game.removeGlobalSkill=()=>{};game.playAudio=()=>{};
		let sprite;
		globalThis.decadeUI={extensionName:"test",animation:{
			gl:{},renderer:{},getSpineBounds:()=>null,playSpine(s){sprite=s;return{id:1}}
		}};
		await animateSkill.mx_start.content();
		assert.equal(sprite?.name,name);
		for(const [width,height] of [[1280,720],[960,540]]){
			const node={_containerRect:{width,height},bounds:{size:{x:1000,y:1000}},_scaleWithDocumentZoom:true};
			sprite.onready(node);
			assert.equal(node.scale,Math.min(width/1000,height/1000)*factor);
			assert.equal(node.scaleX,node.scale);
			assert.equal(node.scaleY,node.scale);
			assert.equal(node._scaleWithDocumentZoom,false);
		}
	}
});

test("mobile battle does not render a second decorative cap over the rounded mask",()=>{
 const layout=readFileSync(new URL("../src/styles/layout.css",import.meta.url),"utf8");
 assert.match(layout,/data-dynamic-skin-outcrop="on"[^{}]*> \.cap\s*\{[^}]*display:\s*none\s*!important/);
});

test("plain skill popup glyphs explicitly use opaque white fill without stroke, independent of nature colors",()=>{
 const css=readFileSync(new URL("../src/styles/animation.css",import.meta.url),"utf8");
 const rule=css.match(/\.damage\.skill-popup[^{}]*> :is\(\.char-left, \.char-right\)\s*\{([^}]+)\}/)?.[1]||"";
 assert.match(rule,/-webkit-text-fill-color:\s*#ffffff\s*!important/);
 assert.match(rule,/-webkit-text-stroke:\s*0(?:px)?\s*!important/);
});
