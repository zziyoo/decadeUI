import { game, lib } from "noname";

// 千幻 5.2.1T 首次启动会覆盖两个公开开关。单独记录十周年菜单的选择，
// 即使千幻先执行 precontent，也能恢复用户明确关闭的设置。
const preference = "extension_十周年UI_dynamicSkinPreference";

export function saveDynamicSkinPreference(value) {
	game.saveConfig(preference, !!value);
	game.saveConfig("extension_十周年UI_dynamicSkin", !!value);
	game.saveConfig("dynamicSkin", !!value);
}

export function restoreDynamicSkinPreference(initialValue) {
	const config = lib.config;
	if (config.extension_十周年UI_dynamicSkin === false) {
		if (config[preference] !== false) game.saveConfig(preference, false);
		return;
	}
	if (config.qhly_currentViewSkin !== undefined && (initialValue === false || config[preference] === false)) {
		saveDynamicSkinPreference(false);
	}
}

const SAVE_KEY = "extension_十周年UI_dynamicSkinChoice";

function getSavedSkins() {
	if (!lib.config[SAVE_KEY] || "object" != typeof lib.config[SAVE_KEY]) {
		const legacy = lib.config.extension_十周年UI_dynamicSkin;
		lib.config[SAVE_KEY] = legacy && "object" == typeof legacy ? { ...legacy } : {};
		if (legacy && "object" == typeof legacy) game.saveConfig(SAVE_KEY, lib.config[SAVE_KEY]);
	}
	return lib.config[SAVE_KEY];
}

export function saveSelectedSkin(character, skinName) {
	const saved = getSavedSkins();
	saved[character] = skinName;
	game.saveConfig(SAVE_KEY, saved);
}

// 千幻启用时保留其选肤权。已删除的旧皮肤退回当前列表第一项。
export function getDynamicSkinChoice(character, skins) {
	const saved = getSavedSkins()[character];
	if (saved === "none") return null;
	if (typeof saved === "string" && Object.prototype.hasOwnProperty.call(skins, saved)) return saved;
	return Object.keys(skins)[0] ?? null;
}

export function cloneSkinConfig(skin, skinName) {
	const data = { ...(skin || {}), skinName };
	if (typeof data.localePath === "string" && data.localePath) {
		const prefix = data.localePath.replace(/\/+$/, "") + "/";
		for (const key of ["name", "background"]) {
			const path = data[key];
			if (typeof path !== "string" || !path || /^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(path) || path.startsWith(prefix)) continue;
			data[key] = prefix + path;
		}
	}
	return data;
}
