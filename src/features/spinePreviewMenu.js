import { ui, lib } from "noname";

let menuButton = null;

export function updateSpinePreviewMenu() {
	if (!lib.config.extension_十周年UI_showSpinePreviewMenu) {
		menuButton?.remove();
		menuButton = null;
		return;
	}
	if ((!ui.system1 && !ui.system2) || menuButton?.isConnected) return;
	menuButton = ui.create.system("Spine/SK预览", () => window.decadeUI.decadeAnimationTools.openPreview(), true);
}

export function setupSpinePreviewMenu() {
	window.decadeUI.updateSpinePreviewMenu = updateSpinePreviewMenu;
	// 首次初始化时系统栏可能尚未挂载，牌桌就绪后再同步一次。
	lib.arenaReady?.push(updateSpinePreviewMenu);
	updateSpinePreviewMenu();
}
