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
