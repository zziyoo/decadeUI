import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

// Run the production checkEnd hook using a minimal noname/hand-tip fixture.
const state = {};
const fixtureKey = "__decadeCardPromptCountFixture";
globalThis[fixtureKey] = state;
globalThis.window = {};
const player = { getCards: () => [] };
const game = { me: player };
const ui = { selected: { cards: [] } };
const get = {
	select: value => typeof value === "function" ? get.select(value()) : typeof value === "number" ? [value, value] : value,
	skillTranslation: name => name,
	translation: name => name,
};
let checkEnd;
const lib = {
	config: { "extension_十周年UI_cardPrompt": true, "extension_十周年UI-Stars_cardPrompt": true },
	hooks: {
		checkBegin: { add() {} },
		checkButton: { add() {} },
		checkEnd: { add(callback) { checkEnd = callback; } },
	},
	translate: {},
};
Object.assign(state, { lib, game, ui, get, _status: {} });
globalThis.decadeUI = {
	showHandTip() {
		return {
			text: "",
			appendText(value) { this.text += value; },
			strokeText() {},
			show() {},
			close() {},
		};
	},
};
const source = readFileSync(new URL("../src/ui/cardPrompt.js", import.meta.url), "utf8");
const stubModule = "data:text/javascript," + encodeURIComponent(
	"export const { lib, game, ui, get, _status } = globalThis." + fixtureKey + ";"
);
const moduleSource = source.replace('from "noname"', "from " + JSON.stringify(stubModule));
assert.notEqual(moduleSource, source);
const { initCardPrompt } = await import("data:text/javascript;base64," + Buffer.from(moduleSource).toString("base64"));
initCardPrompt({ game, ui });
assert.equal(typeof checkEnd, "function");

const card = (...classes) => ({ classList: { contains: name => classes.includes(name) } });
async function discard(range, cards, selected = [], forced = true, position = "h") {
	player.getCards = cards === null ? undefined : value => {
		assert.equal(value, position);
		return cards;
	};
	ui.selected.cards = selected;
	const event = {
		name: "chooseToDiscard", player, forced, position, selectCard: range,
		getParent: () => ({ skill: "墨影" }),
		filterCard: () => { throw new Error("UI must not re-run game rules"); },
	};
	const before = range.slice();
	const beforeSelection = selected.slice();
	checkEnd(event);
	await delay(5);
	assert.deepEqual(range, before);
	assert.deepEqual(ui.selected.cards, beforeSelection);
	return ui.cardDialog.text;
}
async function respond(range, prompt2, name = "chooseToRespond", parent = null) {
	player.getCards = () => [];
	ui.selected.cards = [];
	const event = {
		name, player, selectCard: range, prompt2, getParent: () => parent,
		respondTo: [player, { name: "杀" }],
	};
	checkEnd(event);
	await delay(5);
	return ui.cardDialog.text;
}

test("unbounded discard uses the current selectable hand cards, never Infinity", async () => {
	const a = card("selectable");
	const b = card("selectable");
	const invalid = card("unselectable");
	assert.equal(await discard([1, Infinity], [a, b, invalid]), "墨影：请弃置0/2张手牌（至少1张）");
	const selected = card("selectable", "selected");
	assert.equal(await discard([1, Infinity], [selected, b, invalid], [selected]), "墨影：请弃置1/2张手牌（至少1张）");
});
test("unbounded discard changes with currently eligible equipment and selected cards", async () => {
	const selected = card("selected");
	const valid = card("selectable");
	const invalid = card();
	assert.equal(await discard([1, Infinity], [selected, valid, invalid], [selected], false, "e"), "墨影：是否弃置1/2张装备牌（至少1张）？");
});
test("unbounded discard without card inventory must not invent a maximum", async () => {
	assert.equal(await discard([1, Infinity], null), "墨影：请弃置手牌（已选0张，至少1张）");
});
test("finite and legacy negative maxima retain existing rendering and rule semantics", async () => {
	assert.equal(await discard([1, 3], [card("selectable")]), "墨影：请弃置0/3张手牌（至少1张）");
	assert.equal(await discard([2, 2], []), "墨影：请弃置0/2张手牌");
	assert.equal(await discard([1, -1], []), "墨影：请弃置0/1张手牌");
});
test("unbounded responses use a minimum, but explicit and finite counts remain exact", async () => {
	assert.equal(await respond([1, Infinity]), "请使用至少1张牌响应杀");
	assert.equal(await respond([0, Infinity]), "请使用任意张牌响应杀");
	assert.equal(await respond([1, Infinity], "共需2张"), "请使用2张牌响应杀");
	assert.equal(await respond([2, 2]), "请使用2张牌响应杀");
});


test("virtual response material sentinel -1 never becomes a negative requested card count", async () => {
    assert.equal(await respond(-1), "请使用1张牌响应杀");
    assert.equal(await respond([-1, -1], undefined, "chooseToUse"), "请使用1张牌响应杀");
    assert.equal(await respond(() => -1), "请使用1张牌响应杀");
    assert.equal(await respond([-1, -1], "共需2张"), "请使用2张牌响应杀");
    assert.equal(await respond(-1, undefined, "chooseToRespond", {shanRequired: 2}), "请使用2张牌响应杀");
    assert.equal(await respond([1, -1]), "请使用1张牌响应杀");
    assert.equal(await respond([0, 0]), "请使用1张牌响应杀");
});
test("negative all-card discard range shows actual selected and eligible cards", async () => {
    const a = card("selected");
    const b = card("selected");
    assert.equal(await discard([-1, -1], [a,b,card("unselectable")], [a,b]), "墨影：请弃置2/2张手牌");
    assert.equal(await discard([-1, -1], null), "墨影：请弃置手牌（已选0张）");
});
