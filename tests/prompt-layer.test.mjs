import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const css = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const rules = source => [...source.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
	.map(([, selector, body]) => [selector.trim(), body.match(/(?:^|;)\s*z-index:\s*(\d+)\s*;/)?.[1]])
	.filter(([, value]) => value !== undefined)
	.map(([selector, value]) => [selector, Number(value)]);
const layer = (source, selector) => rules(source).find(([name]) => name === selector)?.[1];
const dialog = css("src/styles/dialog.css");
const layout = css("src/styles/layout.css");
const hand = rules(layout).find(([selector]) => selector.includes("#arena > .hand-wrap"))?.[1];

test("文本提示在手牌之上、技能按钮之下，普通选择弹窗保持原层级", () => {
	const prompt = layer(dialog, "#arena.decadeUI > .dialog.prompt:not(.addNewRow)");
	assert.equal(layer(layout, "#arena > .dialog"), 12);
	for (const value of [prompt, layer(dialog, "#arena > .hand-tip"), layer(dialog, "#arena > .hand-tip-info")]) {
		assert.ok(value > hand && value < 5, `提示层级 ${value} 应在手牌和技能之间`);
	}
});

test("各触屏及桌面技能样式的主容器均高于文字提示，原高层技能不降低", () => {
	const fallback = layer(css("ui/styles/base.css"), ":where(#arena.decadeUI) > :is(.skill-control, .skill-controlzuoshou, .gskill-control)");
	assert.equal(fallback, 5);
	for (const skin of ["shizhounian", "shousha", "xinsha", "online", "baby", "codename", "3dol"]) {
		for (const variant of ["", "window/"]) {
			const path = `ui/styles/skill/${variant}${skin}.css`;
			const rootRules = rules(css(path)).filter(([selector]) =>
				selector.split(",").every(s => /(?:^|>\s*)\.(?:g?skill-control|skill-controlzuoshou)$/.test(s.trim())));
			assert.ok(rootRules.length > 0, path);
			for (const [selector, value] of rootRules) {
				assert.ok(value >= 5, `${path}: ${selector} has z-index ${value}`);
				if (["online", "3dol"].includes(skin) && selector.includes('data-right-layout="on"')) assert.equal(value, 8);
			}
		}
	}
});
