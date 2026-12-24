/**
 * @fileoverview 整体外观配置定义
 * @description 纯配置数据，不包含业务逻辑
 * @module config/definitions/appearance
 */
import { createCollapseTitle, createCollapseEnd } from "../utils.js";
import { dynamicBackgroundItems } from "../../animation/backgroundAnimation.js";
import { onExtensionToggleClick, onExtensionToggleUpdate, onNewDecadeStyleClick, onNewDecadeStyleUpdate, onOutcropSkinClick, onOutcropSkinUpdate, onBorderLevelUpdate, onAloneEquipUpdate, onMeanPrettifyClick, onDynamicBackgroundClick, onDynamicSkinClick, onDynamicSkinOutcropUpdate, onDynamicSkinZoomCompatClick } from "../handlers/appearance-handlers.js";
import { game, ui } from "noname";

/**
 * 扩展开关配置
 * @type {Object}
 */
export const extensionToggle = {
	clear: true,
	onclick: onExtensionToggleClick,
	update: onExtensionToggleUpdate,
};

/**
 * 新版配置菜单配置
 * @type {Object}
 */
export const newConfigWindow = {
	name: "打开新版菜单",
	intro: "在独立窗口中打开现代化的配置界面",
	clear: true,
	onclick() {
		if (window.decadeUI?.showConfigWindow) {
			window.decadeUI.showConfigWindow();
		}
	},
};

/**
 * 调试助手配置
 * @type {Object}
 */
export const eruda = {
	name: "调试助手",
	init: false,
};

/**
 * 整体外观折叠标题
 * @type {Object}
 */
export const outward_title = createCollapseTitle("outward_title", "整体外观");

/**
 * 切换样式配置
 * @type {Object}
 */
export const newDecadeStyle = {
	name: "切换样式",
	intro: "切换武将边框样式和界面布局，选择不同设置后游戏会自动重启，电脑端支持Alt+1~7 快捷切换",
	init: "on",
	item: {
		on: "十周年",
		off: "移动版",
		othersOff: "一将成名",
		onlineUI: "online",
		babysha: "欢乐三国杀",
		codename: "名将杀",
		threedol: "ol3d",
	},
	onclick: onNewDecadeStyleClick,
	update: onNewDecadeStyleUpdate,
};

/**
 * 露头样式配置
 * @type {Object}
 */
export const outcropSkin = {
	name: "露头样式",
	init: "off",
	item: { shizhounian: "十周年露头", shousha: "手杀露头", off: "关闭" },
	update: onOutcropSkinUpdate,
	onclick: onOutcropSkinClick,
};

/**
 * 边框风格配置
 * @type {Object}
 */
export const borderStyle = {
	name: "边框风格•仅一将",
	intro: "切换阵营边框的图片风格",
	init: "xinsha",
	item: {
		xinsha: "赤炎",
		dragon2: "玄墨",
		dragon3: "耀金",
		dragon4: "龙旗",
	},
	onclick(item) {
		game.saveConfig("extension_十周年UI_borderStyle", item);
		if (window.decadeUI) {
			ui.arena.dataset.borderStyle = item;
			onBorderLevelUpdate();
		}
	},
};

/**
 * 等阶边框配置
 * @type {Object}
 */
export const borderLevel = {
	name: "等阶边框",
	init: "five",
	item: { one: "一阶", two: "二阶", three: "三阶", four: "四阶", five: "五阶", random: "随机" },
	update: onBorderLevelUpdate,
};

/**
 * 单独装备栏配置
 * @type {Object}
 */
export const aloneEquip = {
	name: "单独装备栏",
	intro: "切换玩家装备栏为单独装备栏或非单独装备栏",
	init: true,
	update: onAloneEquipUpdate,
};

/**
 * 菜单美化配置
 * @type {Object}
 */
export const meanPrettify = {
	name: "菜单美化",
	intro: "开启全屏的菜单样式",
	init: false,
	onclick: onMeanPrettifyClick,
};

export const dynamicBackground = {
	name: "动态背景",
	init: "off",
	item: dynamicBackgroundItems,
	onclick: onDynamicBackgroundClick,
};

/**
 * 动态皮肤配置
 * @type {Object}
 */
export const dynamicSkin = {
	name: "动态皮肤",
	intro: "开启后显示动态皮肤，阵亡后也保留",
	init: false,
	onclick: onDynamicSkinClick,
};

/**
 * 动皮露头配置
 * @type {Object}
 */
export const dynamicSkinOutcrop = {
	name: "动皮露头",
	intro: "开启后动态皮肤使用「露头样式」所选的样式；未选择露头样式时使用十周年样式",
	init: false,
	update: onDynamicSkinOutcropUpdate,
};

export const dynamicSkinZoomCompat = {
	name: "缩放兼容",
	intro: "安装了「皮肤切换」扩展且动皮错位时打开；未安装该扩展请保持关闭",
	init: false,
	onclick: onDynamicSkinZoomCompatClick,
};

/**
 * 击杀特效配置
 * @type {Object}
 */
export const killEffect = {
	name: "击杀特效",
	intro: "开启后，击杀敌方角色时会显示击杀特效",
	init: true,
};

/**
 * 角色互动大字配置
 * @type {Object}
 */
export const actionText = {
	name: "角色互动大字",
	intro: "技能、卡牌等文字生效时的显示。",
	init: true,
};

/**
 * 整体外观折叠结束标记
 * @type {Object}
 */
export const outward_title_end = createCollapseEnd("outward_title");

/**
 * 整体外观配置集合
 * @type {Object}
 */
export const appearanceConfigs = {
	extensionToggle,
	newConfigWindow,
	eruda,
	outward_title,
	newDecadeStyle,
	outcropSkin,
	borderStyle,
	borderLevel,
	aloneEquip,
	meanPrettify,
	dynamicBackground,
	dynamicSkin,
	dynamicSkinOutcrop,
	dynamicSkinZoomCompat,
	killEffect,
	actionText,
	outward_title_end,
};
