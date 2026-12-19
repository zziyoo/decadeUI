import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { runInThisContext } from "node:vm";

// 只模拟游戏环境、DOM 和 GPU，使用项目自带的 3.6 运行时及技能骨骼。
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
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
	clientWidth = 1280;
	clientHeight = 720;
	getContext() { return new WebGL2RenderingContext(); }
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
setupGameAnimation(lib, game, ui, get, ai, _status);
decadeUI.effect = { skill: playSkillEffect };
const ap = decadeUI.animation;
const renderer = ap.renderer;
const disposed = [];
const manager = {
	assets: {},
	get(path) { return this.assets[path]; },
	loadText(path, done) { done(path, this.assets[path] = read(path)); },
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
