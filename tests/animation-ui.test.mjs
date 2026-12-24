import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
	resolve(name, context, next) {
		if (name !== "noname") return next(name, context);
		return { url: "data:text/javascript,export const lib={config:{},arenaReady:[]},game={},ui={},get={},ai={},_status={}", shortCircuit: true };
	},
});

const { lib, game, ui } = await import("noname");
globalThis.window = globalThis;
globalThis.decadeUI = { dynamicSkin: { hero: { default: {} } } };
globalThis.document = new EventTarget();

test("顶部预览入口等系统栏就绪后创建，与设置项共用预览器，关闭开关即移除", async () => {
	const { setupDecadeAnimationTools } = await import("../src/skins/decadeAnimationTools.js");
	const { setupSpinePreviewMenu } = await import("../src/features/spinePreviewMenu.js");
	const { showSpinePreviewMenu, spinePreview } = await import("../src/config/definitions/misc.js");
	const tools = setupDecadeAnimationTools();
	let opened = 0;
	tools.openPreview = () => opened++;
	assert.equal(decadeUI.dynamicSkin.hero.default.skinName, "default");

	const buttons = new Set();
	ui.create = {
		system(name, click) {
			const button = { click, isConnected: true, remove() { buttons.delete(button); } };
			buttons.add(button);
			return button;
		},
	};
	lib.config.extension_十周年UI_showSpinePreviewMenu = true;
	setupSpinePreviewMenu();
	assert.equal(buttons.size, 0);
	ui.system1 = {};
	lib.arenaReady.forEach(fn => fn());
	showSpinePreviewMenu.update();
	assert.equal(buttons.size, 1);
	[...buttons][0].click();
	spinePreview.onclick();
	assert.equal(opened, 2);
	lib.config.extension_十周年UI_showSpinePreviewMenu = false;
	showSpinePreviewMenu.update();
	assert.equal(buttons.size, 0);
});

test("Alt+7 选择 ol3d，三个 UI 插件沿用 online 的 DOM 结构", async t => {
	const { setupStyleHotkeys } = await import("../src/features/styleHotkeys.js");
	game.saveConfig = (key, value) => { lib.config[key] = value; };
	game.reload = t.mock.fn();
	t.mock.timers.enable({ apis: ["setTimeout"] });
	setupStyleHotkeys();
	const press = key => document.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { key, altKey: true }));
	assert.ok(press("8"));
	assert.equal(press("7"), false);
	assert.equal(lib.config.extension_十周年UI_newDecadeStyle, "threedol");
	t.mock.timers.tick(100);
	assert.equal(game.reload.mock.callCount(), 1);
	for (const plugin of ["character", "lbtn", "skill"]) {
		const { getCurrentSkin } = await import(`../ui/${plugin}/skins/index.js`);
		assert.equal(getCurrentSkin(), "online");
	}
});
