import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
registerHooks({resolve(name, context, next) {
	if (name === "noname") return {url:"data:text/javascript,export const lib={config:{},skill:{}},game={},ui={},get={},ai={},_status={}",shortCircuit:true};
	return next(name,context);
}});
const {lib,game,ui,get}=await import("noname");
const {playerMarkSkillCharacter}=await import(process.env.DUI_TEST_BUILT === "1" ? "../dist/src/overrides/player/marks.js" : "../src/overrides/player/marks.js");
const {setBasePlayerMethods}=await import("../src/overrides/player/base.js");
const {playerSetModeState}=await import("../src/overrides/player/state.js");
const src=readFileSync(new URL("../src/core/decadeUI.js",import.meta.url),"utf8");

// The actual ride object's registration expression, applied in the same way that
// initOverride installs it. Noname's reconnect branch checks truthiness, not mode.
function installModeState(baseMethod, player) {
	const registration=src.split("\n").find(line=>line.includes("setModeState: playerSetModeState"));
	assert.ok(registration,"setModeState registration missing");
	const base={lib:{element:{player:{setModeState:baseMethod}}}};
	Object.assign(player, new Function("base","playerSetModeState", "return ({"+registration.trim()+"});")(base,playerSetModeState));
}
test("普通模式未定义setModeState时保留本体重连默认分支",()=>{
	const player={init(){this.initCount=(this.initCount??0)+1}};
	installModeState(undefined,player);
	assert.equal(typeof player.setModeState,"undefined");
	// the unmodified v1.11.7 reinit branch
	if(player.setModeState) player.setModeState({});
	else player.init("test");
	assert.equal(player.initCount,1);
});
test("国战等原生存在setModeState时保持委托且座位显示不重复初始化",()=>{
	const native=function(info){this.received=info;return this};
	setBasePlayerMethods({setModeState:native});
	const player={node:{seat:{}},init(){throw Error("unexpected init")}};
	installModeState(native,player);
	get.cnNumber=(n)=>String(n);
	assert.equal(player.setModeState({seat:3}),player);
	assert.deepEqual(player.received,{seat:3});
	assert.equal(player.node.seat.innerHTML,"3");
});
function node() {
	const classes=new Set();
	return {children:[],style:{},classList:{add(...xs){xs.forEach(x=>classes.add(x))},remove(...xs){xs.forEach(x=>classes.delete(x))},contains:x=>classes.has(x)},
		appendChild(el){this.children.push(el);return el},addEventListener(){},setBackground(target,kind){this.background=[target,kind]},innerHTML:""};
}
function createFixture() {
	const videos=[], player={marks:{},node:{marks:node()}};
	const remoteUI={create:{div(cls,parent){const n=node();if(parent)parent.appendChild(n);return n;}},click:{card(){}},updatem(){}};
	const remoteGame={addVideo(...args){videos.push(args)}};
	return {player,ui:remoteUI,game:remoteGame,videos,lib:{config:{},skill:{demo:{intro:{mark(){}}}}}};
}
test("联机武将标记广播在独立接收环境中能够创建、刷新并保留头像",()=>{
	const local=createFixture(), remote=createFixture();
	Object.assign(ui,local.ui);Object.assign(lib,local.lib);
	const send=(func,...args)=>runInNewContext("("+func.toString()+")",remote)(remote.player,...args.slice(1));
	Object.assign(game,{...local.game,broadcastAll(func,...args){send(func,...args);func(...args)},broadcast:send});
	playerMarkSkillCharacter.call(local.player,"id","target1","demo","content");
	const mark=remote.player.marks.id;
	assert.equal(mark.text.background[0],"target1");
	assert.equal(mark.classList.contains("skillmark"),true);
	assert.equal(mark.info.content,"content");
	playerMarkSkillCharacter.call(local.player,"id","target2","demo","next");
	assert.equal(remote.player.marks.id,mark);
	assert.equal(mark.text.background[0],"target2");
	assert.deepEqual(remote.videos.map(x=>x[0]),["markCharacter","changeMarkCharacter"]);
	assert.equal(remote.player.node.marks.children.length,1);
	playerMarkSkillCharacter.call(local.player,"id","target3","demo","local",true);
	assert.equal(remote.player.marks.id.text.background[0],"target2");
	assert.equal(local.player.marks.id.text.background[0],"target3");
});
test("斗转星移和千幻的全局body:has选择器不再参与武将卡子树样式失效",()=>{
	for(const file of ["layout.css","player2.css"]) {
		const css=readFileSync(new URL("../src/styles/"+file,import.meta.url),"utf8");
		assert.equal(/body:has\(/.test(css),false,file);
	}
});
test("兼容弹窗监听仅覆盖直接body子节点及斗转星移弹窗，不观察对局卡牌子树",async()=>{
	const {setupOverlayLayers}=await import("../src/core/overlay-layers.js");
	const observers=[];
	class FakeObserver {
		constructor(fn){this.fn=fn;this.targets=[];observers.push(this)}
		observe(target,options){this.targets.push({target,options})}
		disconnect(){this.targets=[]}
	}
	const old=globalThis.MutationObserver;
	globalThis.MutationObserver=FakeObserver;
	function el(...names){
		const set=new Set(names);
		return {children:[],style:{display:""},classList:{contains:k=>set.has(k),toggle(k,value){if(value)set.add(k);else set.delete(k)},add:k=>set.add(k),remove:k=>set.delete(k)},querySelector(){return this.children.find(c=>c.classList.contains("dz_sel_identity_tip"))}};
	}
	try {
		const body=el(), arena=el("arena"), popup=el("dz-bigBg"), skin=el("qhly-chgskin-background");
		body.children=[arena];
		setupOverlayLayers(body);setupOverlayLayers(body);
		assert.equal(observers.length,2);
		const [popupObserver,rootObserver]=observers;
		assert.equal(rootObserver.targets.find(t=>t.target===body).options.subtree,undefined);
		assert.equal(rootObserver.targets.find(t=>t.target===arena).options.subtree,undefined);
		assert.equal(popupObserver.targets.length,0);
		body.children.push(popup,skin);rootObserver.fn();
		assert.equal(popupObserver.targets.length,1);
		assert.equal(popupObserver.targets[0].target,popup);
		assert.equal(body.classList.contains("dui-qhly-skin-window-open"),true);
		assert.equal(body.classList.contains("dui-dz-identity-tip-open"),false);
		popup.children.push(el("dz_sel_identity_tip"));popupObserver.fn();
		assert.equal(body.classList.contains("dui-dz-identity-tip-open"),true);
		popup.classList.add("hidden");skin.style.display="none";rootObserver.fn();
		assert.equal(body.classList.contains("dui-dz-identity-tip-open"),false);
		assert.equal(body.classList.contains("dui-qhly-skin-window-open"),false);
		body.children=[arena];rootObserver.fn();
		assert.equal(popupObserver.targets.length,0);
	} finally {globalThis.MutationObserver=old}
});
test("未安装十周年的接收端继续使用本体武将标记结构",()=>{
	const local=createFixture(), remote=createFixture();
	Object.assign(ui,local.ui);Object.assign(lib,local.lib);
	remote.window={};
	remote.player.markCharacter=(target,info)=>{
		const mark=node();mark.setBackground(target,"character");mark.info=info;
		remote.player.node.marks.appendChild(mark);
		return mark;
	};
	const send=(func,...args)=>runInNewContext("("+func.toString()+")",remote)(remote.player,...args.slice(1));
	Object.assign(game,{...local.game,broadcast:send});
	playerMarkSkillCharacter.call(local.player,"native","target1","demo","content");
	const mark=remote.player.marks.native;
	assert.equal(mark.background[0],"target1");
	assert.equal(mark._name,"target1");
	assert.equal(mark.text,undefined);
	playerMarkSkillCharacter.call(local.player,"native","target2","demo","next");
	assert.equal(remote.player.marks.native,mark);
	assert.equal(mark.background[0],"target2");
	assert.equal(remote.player.node.marks.children.length,1);
});
