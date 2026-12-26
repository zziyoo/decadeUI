import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { runInThisContext } from "node:vm";

// 只模拟游戏环境、DOM 和 GPU，使用项目自带的 3.6 运行时及技能骨骼。
const file = path => new URL("../" + path, import.meta.url);
const read = path => readFileSync(file(path), "utf8");
const flush = () => new Promise(resolve => setImmediate(resolve));
registerHooks({
	resolve(name, context, next) {
		if (name !== "noname") return next(name, context);
		return { url: "data:text/javascript,export const lib={},game={},ui={},get={},ai={},_status={}", shortCircuit: true };
	},
});

class HTMLElement {
	constructor(className = "") { this.className = className; }
	classList = { contains: key => this.className.split(" ").includes(key) };
	style = {};
	isConnected = true;
	children = [];
	clientWidth = 130;
	clientHeight = 180;
	getBoundingClientRect() { return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight }; }
	appendChild(child) { this.children.push(child); child.parentNode = this; }
	remove() { this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1); }
	removeSelf() {}
	addEventListener() {}
}
class WebGL2RenderingContext { isContextLost() { return false; } }
class HTMLCanvasElement extends HTMLElement {
	classList = { add() {} };
	clientWidth = 1280;
	clientHeight = 720;
	getContext(type, options) {
		(this.contextRequests ??= []).push({ type, options: { ...options } });
		return new WebGL2RenderingContext();
	}
}
class Image {
	width = 400;
	height = 600;
	set src(value) { this.url = value; queueMicrotask(() => this.onload()); }
}

const spine = runInThisContext(read("src/libs/spine.js") + "\nspine;");
Object.assign(globalThis, {
	window: globalThis, self: globalThis, HTMLElement, HTMLCanvasElement, Image, WebGL2RenderingContext,
	documentZoom: 1, devicePixelRatio: 2, innerWidth: 1280, innerHeight: 720, tl_spine_36: spine, decadeUIPath: "",
	document: { body: new HTMLElement(), getElementById: () => null, createElement: () => new HTMLCanvasElement() },
	addEventListener() {}, requestAnimationFrame() {},
	decadeUI: { element: { create: name => new HTMLElement(name) }, bodySensor: { addListener() {} }, config: {}, delay() {} },
});

const { lib, game, ui, get, ai, _status } = await import("noname");
Object.assign(lib, {
	config: { skin: {} }, element: { player: {} }, hooks: { uncheckTarget: [] }, animate: { card: {}, skill: {} },
	arenaReady: [], card: {}, characterPack: {}, assetURL: "",
});
Object.assign(game, { addVideo() {}, broadcastAll(callback, ...args) { callback(...args); } });
Object.assign(get, { itemtype: () => "player", character: name => ({ img: name + ".jpg" }), mode: () => "", slimNameHorizontal: name => name });
ui.arena = new HTMLElement();
const { setupGameAnimation } = await import("../src/animation/gameIntegration.js");
const { assetList } = await import("../src/animation/configs/assetList.js");
const { playSkillEffect } = await import("../src/effects/skill.js");
const { playerSkill } = await import("../src/overrides/player/animations.js");
const name = "effect_xianding";
assetList.splice(0, assetList.length, { name, fileType: "json" });
// 皮肤切换在十周年之前已提供这些构造器及活着的 Worker。
const foreignWorker = { capacity: 2 };
const foreignDuilib = { DynamicPlayer: class ForeignDynamicPlayer {}, AnimationPlayer: class ForeignAnimationPlayer {}, DynamicWorkers: [foreignWorker], BUILT_ID: 37 };
const foreignEntries = { ...foreignDuilib };
globalThis.newDuilib = foreignDuilib;
setupGameAnimation(lib, game, ui, get, ai, _status);
decadeUI.effect = { skill: playSkillEffect };
const ap = decadeUI.animation;
const renderer = ap.renderer;
const disposed = [];
const manager = {
	assets: {},
	get(path) { return this.assets[path]; },
	loadText(path, done) { done(path, this.assets[path] = read(path)); },
	loadBinary(path, done) { done(path, this.assets[path] = new Uint8Array(readFileSync(file(path)))); },
	loadTexture(path, done) { done(path, this.assets[path] = new spine.FakeTexture({ width: 1024, height: 2048 })); },
	textureLoader(image) { return { image, dispose: () => disposed.push(image.url) }; },
};
renderer.spineComponents["3.6"] = { assetManager: manager };
renderer._detectVersion = async () => "3.6";

test("首次播放立即返回句柄，单独停止和停止全部都能取消在途请求", async () => {
	const first = decadeUI.loopSpine(name);
	const second = decadeUI.loopSpine(name);
	assert.equal(decadeUI.stopSpine(first), first);
	assert.ok(first.completed);
	assert.equal(second.completed, false);
	decadeUI.stopSpineAll();
	await flush();
	assert.ok(second.completed);
	assert.equal(ap.records.size, 0);
	assert.equal(ap.fullscreenContainer.spineNodes.length, 0);
});

test("取消选择仅删除出牌提示，非可选玩家上的其他常驻循环仍然播放", async () => {
	const player = new HTMLElement("player");
	const persistent = decadeUI.loopSpine(name, { parent: player });
	await flush();
	assert.ok(ap.records.get(persistent.id)?.nodes.length);
	player.className = "player selectable";
	const indicator = decadeUI.loopSpine(name, { parent: player, targetIndicator: true });
	await flush();
	assert.equal(ap.records.size, 2);
	player.className = "player";
	ap.updateDomContainer(ap.domContainers.get(player));
	assert.ok(indicator.completed);
	lib.hooks.uncheckTarget[0](player);
	assert.equal(persistent.completed, false);
	player.isConnected = false;
	ap.updateDomContainer(ap.domContainers.get(player));
	assert.ok(persistent.completed);
	assert.equal(ap.domContainers.size, 0);
});

test("全屏技能按副将更换贴图，按布局像素缩放，停止时清理临时纹理和文字", async () => {
	const player = Object.assign(new HTMLElement("player"), { name: "main", name2: "vice", group: "wei" });
	playerSkill.call(player, "测试", "legend", "red", "vice");
	await flush();
	const [record] = ap.records.values();
	const [node] = record.nodes;
	const image = slot => node.skeleton.findSlot(slot).getAttachment().region.renderObject.texture.image.url;
	assert.equal(image("wujiang"), "vice.jpg");
	assert.match(image("shilidipan"), /bg_xianding_wei\.png$/);
	assert.equal(node.scale, Math.max(1280 / node.bounds.size.x, 720 / node.bounds.size.y));
	assert.deepEqual(ui.arena.children.map(el => el.innerHTML), ["测试", "vice"]);
	decadeUI.stopSpine(record.handle);
	assert.equal(disposed.length, 2);
	assert.equal(ui.arena.children.length, 0);
});

test("创建失败清理空记录，技能回退到本体提示，主动取消则不提示", async t => {
	const fallback = [];
	const player = Object.assign(new HTMLElement("player"), { name: "main", name2: "vice", $fullscreenpop: (...args) => fallback.push(args) });
	const create = t.mock.method(renderer, "createSpineNode", async () => null);
	playerSkill.call(player, "测试", "legend", "red", "vice");
	decadeUI.stopSpine(playSkillEffect(player, "已取消"));
	await flush();
	assert.equal(create.mock.callCount(), 1);
	assert.deepEqual(fallback, [["测试", "red", "vice"]]);
	assert.equal(ap.records.size, 0);
});

test("替换第二张贴图失败时释放第一张贴图、骨骼和记录，并仅回退一次", async t => {
	let disposedCount = 0;
	let fallbackCount = 0;
	t.mock.method(manager, "textureLoader", image => {
		if (image.url === "main.jpg") throw new Error("贴图加载失败");
		return { dispose() { disposedCount++; } };
	});
	const player = Object.assign(new HTMLElement("player"), { name: "main", $fullscreenpop() { fallbackCount++; } });
	const handle = playSkillEffect(player, "测试");
	await flush();
	assert.ok(handle.completed);
	assert.equal(disposedCount, 1);
	assert.equal(fallbackCount, 1);
	assert.equal(ap.records.size, 0);
	assert.equal(ap.fullscreenContainer.spineNodes.length, 0);
	assert.equal(ap.hasSpine(name), false);
});

test("卡牌相同资源的排队请求可单独停止，停止全部也涵盖待加载的卡牌", () => {
	const card = new HTMLElement("card");
	const canvas = new HTMLCanvasElement();
	card.appendChild(canvas);
	let finish;
	const played = [];
	const player = card._ap = {
		canvas, _pendingCardLoads: new Map(), hasSpine: () => false, running: true,
		loadSpine(_, type, done) { finish = done; },
		playSpine(sprite) { played.push(sprite.name); return { completed: false }; },
		stopSpine(node) { node.completed = true; }, stopSpineAll() {},
	};
	ap.cap.animations.push(player);
	const first = decadeUI.loopSpine(name, { parent: card });
	const second = decadeUI.loopSpine(name, { parent: card });
	decadeUI.stopSpine(first);
	finish();
	assert.deepEqual(played, [name]);
	decadeUI.stopSpine(second);
	assert.ok(first.completed && second.completed);
	const third = decadeUI.loopSpine(name, { parent: card });
	decadeUI.stopSpineAll();
	finish();
	assert.ok(third.completed);
	assert.deepEqual(played, [name]);
	ap.cap.animations.pop();
});

test("公共有限循环播放正好 N 遍，最后释放句柄、节点、纹理引用和挂载记录", async () => {
	for (const count of [1, 3]) {
		for (const callback of [false, true]) {
			let completions = 0;
			const parent = new HTMLElement("player");
			const handle = decadeUI.loopSpine({
				name, loopCount: count, ...(callback ? { oncomplete: () => completions++ } : {}),
			}, { parent });
			await flush();
			const record = ap.records.get(handle.id);
			const [node] = record.nodes;
			const { state, skeleton } = node;
			const entry = state.getCurrent(0);
			const duration = entry.animation.duration;
			const step = duration / 10;
			// 真实 Spine AnimationState 产生 complete 事件，不伪造回调或到期计时器。
			state.apply(skeleton);
			for (let frame = 1; frame <= count * 10 + 2 && !handle.completed; frame++) {
				state.update(step);
				state.apply(skeleton);
				if (frame < count * 10 - 1) assert.equal(handle.completed, false);
			}
			assert.equal(handle.completed, true, "有限循环结束后公共句柄必须完成");
			assert.equal(node.loopCount, 0);
			assert.equal(node.destroyed, true);
			assert.equal(ap.records.has(handle.id), false);
			assert.equal(ap.domContainers.has(parent), false);
			assert.equal(ap.hasSpine(name), false);
			assert.equal(completions, callback ? count : 0);
		}
	}
});

test("回血、虚拟伤害与新版伤害数字的 y:20 是距实际玩家底部 20 像素", async t => {
	lib.config.extension_十周年UI_newDecadeStyle = "on";
	t.after(() => { delete lib.config.extension_十周年UI_newDecadeStyle; });
	const player = new HTMLElement("player");
	let rect = { left: 117, top: 231, width: 140, height: 182 };
	player.getBoundingClientRect = () => rect;
	const samples = [
		["playRecoverNumber", "2"],
		["playVirtualDamageNumber", "play2"],
		["playDamageNumber", "2"],
	];
	for (const [method, action] of samples) {
		await t.test(method, async () => {
			try {
				ap[method](player, 2);
				await flush();
				const [record] = ap.records.values();
				const [node] = record.nodes;
				assert.equal(node.state.getCurrent(0).animation.name, action);
				function assertPosition(dpr, frame) {
					ap.updateDomContainer(ap.domContainers.get(player));
					renderer._frameId = frame;
					renderer._frameCanvasScaleX = renderer._frameCanvasScaleY = dpr;
					renderer._updateNodeRenderParams(node, 1280 * dpr, 720 * dpr, 0);
					assert.equal(node.renderX, (rect.left + rect.width / 2) * dpr);
					assert.equal(node.renderY, (720 - rect.top - rect.height) * dpr + 20);
				}
				assertPosition(1, 1);
				rect = { left: 235, top: 112, width: 180, height: 215 };
				assertPosition(2, 2);
			} finally {
				ap.stopSpineAll();
			}
		});
	}
});

test("普通特效的位置数组按实际 DOM 锚点而非动皮设计尺寸计算", async () => {
	const player = new HTMLElement("player");
	const rect = { left: 230, top: 310, width: 100, height: 160 };
	player.getBoundingClientRect = () => rect;
	const handle = decadeUI.loopSpine(name, { parent: player, x: [10, 0.25], y: [-5, 0.75] });
	try {
		await flush();
		const [node] = ap.records.get(handle.id).nodes;
		renderer._frameId = 20;
		renderer._frameCanvasScaleX = renderer._frameCanvasScaleY = 2;
		renderer._updateNodeRenderParams(node, 2560, 1440, 0);
		assert.equal(node.renderX, (rect.left + rect.width * 0.25) * 2 + 10);
		assert.equal(node.renderY, (720 - rect.top - rect.height + rect.height * 0.75) * 2 - 5);
	} finally {
		decadeUI.stopSpine(handle);
	}
});

test("真实 TYBLJ 默认播放第一个动作，显式燃烧动作与技能配置仍生效", async t => {
	const player = new HTMLElement("player");
	const cases = [
		["默认", () => decadeUI.playSpine("TYBLJ"), "TYBLJ_dang"],
		["显式", () => decadeUI.playSpine({ name: "TYBLJ", action: "TYBLJ_huo" }), "TYBLJ_huo"],
		...["rw_tengjia1", "rw_tengjia2", "rw_tengjia3"].map((skill, index) => [
			skill, () => lib.animate.skill[skill].call(player), index === 1 ? "TYBLJ_huo" : "TYBLJ_dang",
		]),
	];
	for (const [label, play, action] of cases) {
		await t.test(label, async () => {
			try {
				play();
				await flush();
				const [record] = ap.records.values();
				const [node] = record.nodes;
				const entry = node.state.getCurrent(0);
				assert.equal(entry.animation.name, action);
				assert.equal(ap.getNodeDuration(node, node.meta), entry.animation.duration * 1000);
			} finally {
				ap.stopSpineAll();
			}
		});
	}
});

test("普通全屏特效的数字坐标是物理像素，未设置的轴保持居中", async () => {
	const handle = decadeUI.loopSpine(name, { x: 20 });
	try {
		await flush();
		const [node] = ap.records.get(handle.id).nodes;
		renderer._frameId = 30;
		renderer._frameCanvasScaleX = renderer._frameCanvasScaleY = 2;
		renderer._updateNodeRenderParams(node, 2560, 1440, 0);
		assert.equal(node.renderX, 20);
		assert.equal(node.renderY, 720);
	} finally {
		decadeUI.stopSpine(handle);
	}
});

test("判定结果先于卡牌资源到达时只播放结果，不补播循环动画", async t => {
	const { tryAddPlayerCardUseTag } = await import("../src/ui/card-utils.js");
	const card = new HTMLElement("card");
	const canvas = new HTMLCanvasElement();
	card.appendChild(canvas);
	card.querySelector = () => ({});
	Object.assign(get, { suit() {}, number() {}, translation() { return ""; } });
	let finish;
	const actions = [];
	const player = card._ap = {
		canvas, _pendingCardLoads: new Map(), hasSpine: () => false, running: true,
		loadSpine(_, type, done) { finish = done; },
		playSpine(sprite) { actions.push(sprite.action); return { completed: false }; },
		stopSpineAll() {},
	};
	ap.cap.animations.push(player);
	t.after(() => ap.cap.animations.pop());
	const event = {
		name: "judge", judgestr: "闪电", result: { card: { clone: card }, judge: 1 },
		addMessageHook(key, fn) { this[key] = fn; },
	};
	tryAddPlayerCardUseTag(card, {}, event, decadeUI);
	event.judgeResult();
	assert.deepEqual(actions, []);
	finish();
	assert.deepEqual(actions, ["play4"]);
});

test("卡牌特效映射指向随包提供的图集和骨骼文件", async () => {
	const { cardEffectMap } = await import("../src/ui/card-utils.js");
	for (const { key } of Object.values(cardEffectMap)) {
		assert.ok(read("assets/animation/" + key + ".atlas").length);
		assert.ok(readFileSync(file("assets/animation/" + key + ".skel")).length);
	}
});

test('普通共享特效恢复旧版配置比例，设备缩放不再重复缩小',async t=>{
 const oldLib=globalThis.lib,oldGame=globalThis.game;
 globalThis.lib={device:'android'};globalThis.game={deviceZoom:.5,documentZoom:.9};window.documentZoom=.9;
 t.after(()=>{globalThis.lib=oldLib;globalThis.game=oldGame;window.documentZoom=1;});
 const player=new HTMLElement('player');
 const handles=[ap.playSpine({name,loop:true},{scale:1,parent:player}),ap.playSpine({name,loop:true},{scale:1})];
 await flush();
 try {
  for(const h of handles){
   const node=ap.records.get(h.id).nodes[0];
   assert.equal(node.scale,1);
   assert.equal(node._scaleWithDocumentZoom,true);
  }
 } finally{for(const h of handles)ap.stopSpine(h);}
});

test("击杀冷缓存实际载入随包提供的 3.6 骨骼，按视觉画布宽度而非像素 backing 缩放", async t => {
	const { playKillEffect } = await import("../src/effects/kill.js");
	const { CONFIG } = await import("../src/effects/config.js");
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const oldWindow = ui.window, oldDialog = decadeUI.dialog, oldAudio = game.playAudio, oldRefresh = ui.refresh;
	ui.window = new HTMLElement("window");
	ui.refresh = () => {};
	game.playAudio = () => {};
	decadeUI.dialog = {
		create(name, parent) {
			const el = new HTMLElement(name);
			el.close = () => {};
			parent?.appendChild(el);
			return el;
		},
	};
	t.after(() => {
		ap.stopSpineAll();
		ui.window = oldWindow;
		decadeUI.dialog = oldDialog;
		game.playAudio = oldAudio;
		ui.refresh = oldRefresh;
	});
	const key = "effect_jisha1";
	assert.equal(ap.getSpineBounds(key), null);
	const player = () => ({ isUnseen: () => false, node: { avatar: { style: { backgroundImage: "url(test)" } } } });
	playKillEffect(player(), player());
	await flush();
	const [record] = ap.records.values();
	const node = record?.nodes[0];
	assert.ok(node?.skeleton);
	assert.equal(node._scaleWithDocumentZoom, false);
	assert.equal(node.scale, node._containerRect.width / node.bounds.size.x * CONFIG.KILL_SCALE);
	assert.equal(ap.canvas.style.zIndex, "12");
	assert.equal(ui.window.children[0].children.some(el => el.className === "li-big"), false);
	t.mock.timers.tick(CONFIG.KILL_CLOSE);
	assert.ok(record.handle.completed);
});

test("实际手杀开战骨骼首播按视觉容器等比缩放，保持原版倍率和加法光效素材", async t => {
	const { animateSkill } = await import("../src/skills/animate.js");
	const oldStyle = lib.config.extension_十周年UI_newDecadeStyle;
	const oldAudio = game.playAudio, oldRemove = game.removeGlobalSkill;
	lib.config.extension_十周年UI_newDecadeStyle = "off";
	game.playAudio = () => {};
	game.removeGlobalSkill = () => {};
	t.after(() => {
		ap.stopSpineAll();
		lib.config.extension_十周年UI_newDecadeStyle = oldStyle;
		game.playAudio = oldAudio;
		game.removeGlobalSkill = oldRemove;
	});
	const key = "effect_youxikaishi_shousha";
	assert.equal(ap.getSpineBounds(key), null);
	await animateSkill.mx_start.content();
	await flush();
	const [record] = ap.records.values();
	const node = record?.nodes[0];
	assert.ok(node?.skeleton);
	assert.equal(node._scaleWithDocumentZoom, false);
	assert.equal(node.scale, Math.min(node._containerRect.width / node.bounds.size.x, node._containerRect.height / node.bounds.size.y) * 1.5);
	assert.equal(node.skeleton.slots.filter(slot => slot.data.blendMode === 1).length, 8);
});

test("普通 Spine 特效沿用旧透明合成，动态皮肤与独立画布默认值不变", async () => {
	const { SharedAnimationPlayer } = await import("../src/animation/SharedAnimationPlayer.js");
	const { SpineRenderer } = await import("../src/animation/SpineRenderer.js");
	const { dynamicCanvasLayers } = await import("../src/animation/containerConfig.js");
	const normal = ap.canvas.contextRequests[0].options;
	assert.equal(normal.alpha, true);
	assert.equal(normal.premultipliedAlpha, true);
	const dom = new SharedAnimationPlayer("", dynamicCanvasLayers.domEffect.canvasId);
	assert.equal(dom.canvas.contextRequests[0].options.premultipliedAlpha, true);
	const dynamicCanvas = new HTMLCanvasElement();
	new SpineRenderer(dynamicCanvas);
	assert.equal(dynamicCanvas.contextRequests[0].options.premultipliedAlpha, false);
	// WebGL2 不可用时，WebGL1 也必须沿用同一透明合成约定。
	const fallback = new HTMLCanvasElement();
	const fake = fallback.getContext.bind(fallback);
	fallback.getContext = (type, options) => {
		const context = fake(type, options);
		return type === "webgl2" ? null : context;
	};
	new SpineRenderer(fallback, { premultipliedAlpha: true });
	assert.deepEqual(fallback.contextRequests.map(({ type, options }) => [type, options.premultipliedAlpha]), [["webgl2", true], ["webgl", true]]);
});

test("已有皮肤切换播放器和活跃 Worker 不能被十周年兼容对象覆盖", () => {
	assert.equal(globalThis.newDuilib, foreignDuilib);
	for (const [key, value] of Object.entries(foreignEntries)) assert.equal(globalThis.newDuilib[key], value, key);
	assert.equal(globalThis.newDuilib.DynamicWorkers[0], foreignWorker);
	assert.equal(typeof globalThis.newDuilib.lerp, "function");
});

test("card canvas stays hidden until a transparent, drawn frame; zero size stays hidden", async()=>{
 const { AnimationPlayer }=await import("../src/animation/AnimationPlayer.js");
 const canvas={style:{visibility:"hidden"},isConnected:true,width:0,height:0,clientWidth:80,clientHeight:60};
 const calls=[];
 const gl=new Proxy({viewport(){},clearColor(...args){calls.push(["clearColor",...args]);},clear(){calls.push(["clear"]);},isContextLost(){return false;}},
  {get(t,k){return k in t?t[k]:(()=>{});}});
 const sprite={update(){},mvp:{values:[]},skeleton:{state:{update(){},apply(){}},updateWorldTransform(){}}};
 const draw={draw(){assert.equal(canvas.style.visibility,"hidden");calls.push(["draw"]);}};
 const shader={setUniform4x4f(){}};
 const player=Object.assign(Object.create(AnimationPlayer.prototype),{canvas,gl,_cardElement:{},nodes:[sprite],bindShader:shader,spine:{shader,batcher:{begin(){},end(){}},skeletonRenderer:draw}});
 player.render(1);
 assert.deepEqual(calls,[["clearColor",0,0,0,0],["clear"],["draw"]]);
 assert.equal(canvas.style.visibility,"visible");
 canvas.clientWidth=0;canvas.width=0;canvas.style.visibility="hidden";calls.length=0;
 player.render(2);
 assert.equal(canvas.style.visibility,"hidden");
 assert.equal(calls.some(c=>c[0]==="draw"),false);
});

test("sequential card effects reuse a bounded idle WebGL surface without losing context", async()=>{
 const {AnimationPlayerPool,PendingCardAnimation}=await import("../src/animation/AnimationPlayerPool.js");
 const pool=Object.assign(Object.create(AnimationPlayerPool.prototype),{size:4,animations:[],assetTypes:new Map()});
 let destroyed=0;
 const owner=new HTMLElement("card"),canvas=new HTMLCanvasElement();owner.appendChild(canvas);
 const ap={canvas,gl:{isContextLost:()=>false},nodes:[],running:false,_cardElement:owner,_cardGeneration:1,_pendingCardLoads:new Map(),destroy(){destroyed++;}};
 owner._ap=ap;pool.animations.push(ap);
 const stale=new PendingCardAnimation(ap);
 pool.releasePlayer(ap);
 assert.equal(destroyed,0);
 assert.equal(owner._ap,undefined);
 for(let i=0;i<100;i++){
  const card=new HTMLElement("card");
  assert.equal(pool.createPlayer(card),ap);
  assert.equal(card._ap,ap);assert.equal(stale.completed,true);
  assert.equal(canvas.style.visibility,"hidden");
  pool.releasePlayer(ap);
  assert.equal(card._ap,undefined);
 }
 assert.equal(destroyed,0);assert.equal(pool.animations.length,0);
 // Incomplete loads must never be recycled into a different card.
 const next=new HTMLElement("card");pool.createPlayer(next);
 ap._pendingCardLoads.set("cold",[]);
 pool.releasePlayer(ap);
 assert.equal(destroyed,1);
});
