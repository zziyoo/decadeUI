import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
	resolve(name, context, next) {
		if (name !== "noname") return next(name, context);
		return { url: "data:text/javascript,export const lib={onresize:[]},game={documentZoom:1},_status={}", shortCircuit: true };
	},
});

let suite = 0;
async function fixture(t, { before, failOnce, onAni } = {}) {
	const scripts = [], requests = [], resize = [];
	const canvas = { id: "layaCanvas", style: {}, classList: { add() {} }, setAttribute() {} };
	const stage = { size: t.mock.fn(), addChild: t.mock.fn() };
	const config = { isAlpha: false, isAntialias: false };
	const runtime = { Browser: { clientWidth: 800, clientHeight: 600 }, Config: config, Render: {}, init: t.mock.fn(() => { runtime.stage = stage; runtime.Render.canvas = canvas; }) };
	let realm;
	const host = { addEventListener(event, fn) { if (event === "resize") resize.push(fn); } };
	const doc = {
		body: { appendChild() {} }, getElementById() { return null; },
		querySelector(selector) { return scripts.find(s => selector.includes(s.src)); },
		createElement(tag) {
			if (tag === "iframe") {
				realm = { document: { ...doc } };
				return { style: {}, setAttribute() {}, contentWindow: realm, remove() {} };
			}
			const script = new EventTarget();
			Object.assign(script, { dataset: {}, remove() { const i = scripts.indexOf(script); if (i >= 0) scripts.splice(i, 1); } });
			return script;
		},
		head: {
			appendChild(script) {
				const kind = script.src.includes("laya.core") ? "core" : "ani";
				scripts.push(script);
				requests.push(kind);
				queueMicrotask(() => {
					if (kind === failOnce) {
						failOnce = null;
						script.onerror?.(new Error("temporary"));
						script.dispatchEvent(new Event("error"));
						return;
					}
					if (kind === "core") Object.assign(realm, { Laya: runtime, Config: config });
					else { runtime.Templet = class {}; onAni?.(realm); }
					script.onload?.();
					script.dispatchEvent(new Event("load"));
				});
			},
		},
	};
	before?.(host, doc);
	globalThis.window = host;
	globalThis.document = doc;
	const { LayaSkPlayer } = await import(`../src/animation/LayaSkPlayer.js?test=${++suite}`);
	return { player: new LayaSkPlayer(), LayaSkPlayer, host, get realm() { return realm; }, requests, resize, canvas, stage, config, runtime };
}

test("a foreign stage, canvas and configuration remain untouched even on an explicit resize", async t => {
	const c = { id: "other", style: { pointerEvents: "auto" }, classList: { add: t.mock.fn() }, setAttribute: t.mock.fn() };
	const stage = { size: t.mock.fn(), scaleMode: "showall", bgColor: "red" };
	const config = { isAlpha: false, isAntialias: false };
	const env = await fixture(t, { before(host) {
		Object.assign(host, { Config: config, Laya: { Templet: class {}, Browser: {}, Render: { canvas: c }, stage } });
	} });
	env.player.resize();
	await assert.rejects(env.player.init(), /Laya/);
	assert.deepEqual(env.requests, []);
	assert.deepEqual(config, { isAlpha: false, isAntialias: false });
	assert.deepEqual([stage.scaleMode, stage.bgColor, stage.size.mock.callCount()], ["showall", "red", 0]);
	assert.deepEqual([c.id, c.style, c.classList.add.mock.callCount(), c.setAttribute.mock.callCount()], ["other", { pointerEvents: "auto" }, 0, 0]);
	assert.equal(env.resize.length, 0);
});

for (const resource of ["Laya", "Config", "canvas"]) {
	test(`refuses an existing ${resource} before injecting global scripts`, async t => {
		const env = await fixture(t, { before(host, doc) {
			if (resource === "canvas") doc.getElementById = id => id === "layaCanvas" ? {} : null;
			else host[resource] = {};
		} });
		await assert.rejects(env.player.init(), /Laya/);
		assert.deepEqual(env.requests, []);
	});
}

for (const failure of ["core", "ani"]) {
	test(`concurrent init and retry of ${failure} failure share one flight; successful core is not reloaded`, async t => {
		const env = await fixture(t, { failOnce: failure });
		const other = new env.LayaSkPlayer();
		const failures = await Promise.allSettled([env.player.init(), env.player.init(), other.init()]);
		assert.deepEqual(failures.map(x => x.status), Array(3).fill("rejected"));
		await Promise.all([env.player.init(), env.player.init(), other.init()]);
		assert.deepEqual(env.requests, failure === "core" ? ["core", "core", "ani"] : ["core", "ani", "ani"]);
		assert.equal(env.runtime.init.mock.callCount(), 1);
		assert.equal(env.player.canvas, env.canvas);
		assert.equal(other.canvas, env.canvas);
		assert.equal(env.resize.length, 2);
		await env.player.init();
		assert.equal(env.resize.length, 2);
	});
}

test("a foreign stage appearing during animation library load is never adopted", async t => {
	const foreign = { size: t.mock.fn() };
	const env = await fixture(t, { onAni(host) { host.Laya.stage = foreign; } });
	await assert.rejects(env.player.init(), /Laya/);
	assert.equal(foreign.size.mock.callCount(), 0);
	assert.equal(env.config.isAlpha, false);
	assert.equal(env.runtime.init.mock.callCount(), 0);
});

test("late resize after a global stage replacement does not operate on the new stage", async t => {
	const env = await fixture(t);
	await env.player.init();
	const foreign = { size: t.mock.fn() };
	env.runtime.stage = foreign;
	env.resize[0]();
	await assert.rejects(env.player.init(), /Laya/);
	assert.equal(foreign.size.mock.callCount(), 0);
});

test("SK scripts must not replace globals or use the game’s storage", async t => {
	const env = await fixture(t, { before(win) {
		win.stage = { foreign: true };
		win.localStorage = { laya: "keep" };
	} });
	const { player, host } = env;
	const ready = player.init();
	const foreign = { Laya: {}, Config: {} };
	Object.assign(host, foreign);
	await ready;
	assert.equal(host.Laya, foreign.Laya);
	assert.equal(host.Config, foreign.Config);
	assert.equal(host.stage.foreign, true);
	assert.equal(host.localStorage.laya, "keep");
	assert.notEqual(env.realm.localStorage, host.localStorage);
});
