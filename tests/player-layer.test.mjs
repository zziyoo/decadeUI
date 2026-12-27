import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, existsSync } from "node:fs";
import { dynamicCanvasLayers } from "../src/animation/containerConfig.js";

const css = path => readFileSync(new URL("../src/styles/" + path, import.meta.url), "utf8");
function layer(text, selector) {
	const rule = text.replace(/\/\*[\s\S]*?\*\//g, "").split("}").find(block =>
		block.split("{")[0].split(",").some(item => item.trim() === selector));
	const index = rule?.split("{")[1]?.match(/\bz-index:\s*(\d+)/);
	assert.ok(index, "missing layer: " + selector);
	return Number(index[1]);
}

for (let index = 1; index <= 7; index++) {
	if (!existsSync(new URL("../src/styles/player" + index + ".css", import.meta.url))) continue;
	test("player" + index + "：等阶框在手牌数、身份与体力之下", () => {
		const text = css("player" + index + ".css");
		const count = layer(text, ".player > .card-count");
		const identity = layer(text, "#arena > .player:not(.minskin) > .identity");
		const hp = layer(text, ".player > .hp-wrap");
		const camp = layer(text, ".player > .camp-wrap");
		const frame = layer(text, ".player > .framebg");
		const skin = dynamicCanvasLayers.player.cssZIndex;
		assert.ok(frame > skin, "普通等阶框必须可见");
		assert.ok(count > Math.max(frame, camp, hp, skin), "手牌数不能被势力框/血条遮挡");
		assert.ok(identity > Math.max(frame, camp, skin), "身份不能被框遮挡");
		assert.ok(hp > Math.max(frame, camp, skin), "体力不能被势力框/等阶框遮挡");
		assert.ok(Math.max(count, identity, hp) < dynamicCanvasLayers.upper.cssZIndex, "武将信息层不能穿透全屏特效");
		if (index === 2) for (const rank of [".player > .long", ".player > .wei"]) {
			assert.ok(layer(text, rank) < Math.min(count, identity, hp), "龙框不能盖住HUD");
		}
	});
}

test("欢乐三国杀龙框不盖住右上角身份与体力", () => {
	const rank = layer(css("layout.css"), 'body[data-style="babysha"] .player > .long');
	const text = css("player5.css");
	assert.ok(rank < layer(text, "#arena > .player:not(.minskin) > .identity"));
	assert.ok(rank < layer(text, ".player > .hp-wrap"));
});
