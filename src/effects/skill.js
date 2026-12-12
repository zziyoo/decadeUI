"use strict";

/**
 * @fileoverview 技能特效模块，处理技能发动时的视觉效果
 */

import { lib, game, ui, get, ai, _status } from "noname";
import { CONFIG, GENERAL_NAME_STYLE } from "./config.js";
import { isPlayer, getName, toKebab, getDefaultAvatar } from "./utils.js";
import { getOutcropStyle, getOutcropImagePath, checkImageExists } from "../ui/outcropAvatar.js";

/**
 * 播放技能特效
 * @param {Object} player - 玩家对象
 * @param {string} skillName - 技能名称
 * @param {string} [vice] - 是否为副将，值为"vice"表示副将
 * @param {string} [color] - 本体技能提示颜色
 * @returns {Object|void} 可取消的播放句柄
 */
export function playSkillEffect(player, skillName, vice, color) {
	if (!isPlayer(player)) return;
	const anim = decadeUI.animation;
	const fallback = () => player.$fullscreenpop?.(skillName, color, vice);
	if (!anim?.gl || !anim.playSpine) return fallback();

	const isVice = vice === "vice";
	const characterName = isVice ? player.name2 : player.name;
	const camp = player.group;
	const textures = [];
	let labels = [];
	const sprite = {
		name: "effect_xianding",
		skelType: "json",
		prepare: () => Promise.all([
			getCharacterImagePath(characterName).then(path => loadImage(path, player, characterName)),
			loadBgImage(camp),
		]),
		onready(node, [charImg, bgImg]) {
			const manager = anim.renderer.spineComponents[node.version].assetManager;
			setAttachment(node.skeleton, "shilidipan", bgImg, manager, textures);
			setAttachment(node.skeleton, "wujiang", charImg, manager, textures);

			// 共享画布绘制时还会乘以 DPR，这里按布局尺寸计算铺满屏幕所需的缩放。
			const size = node.bounds.size;
			const scale = Math.max(node._containerRect.width / size.x, node._containerRect.height / size.y);
			if (!Number.isFinite(scale) || scale <= 0) throw new Error("技能特效尺寸无效");
			node._fullscreenConfiguredScale = undefined;
			node.scale = node.scaleX = node.scaleY = scale;
			labels = createSkillUI(skillName, getName(player, isVice), scale);
		},
		ondestroy() {
			for (const texture of textures) texture.dispose();
			for (const label of labels) label.remove();
		},
		onerror: fallback,
	};
	let handle;
	try {
		handle = anim.playSpine(sprite);
	} catch (error) {
		console.warn("[effect_xianding] 播放失败", error);
	}
	return handle ?? fallback();
}

/**
 * 获取武将图片顺序
 * @param {string} name - 武将名称
 * @returns {Promise<string|null>} 图片路径
 */
async function getCharacterImagePath(name) {
	if (!name) return null;

	const nameinfo = get.character(name);
	const mode = get.mode();

	// 处理国战模式武将名
	let realName = name;
	if (lib.characterPack?.[`mode_${mode}`]?.[name]) {
		if (mode === "guozhan") {
			realName = name.startsWith("gz_shibing") ? name.slice(3, 11) : name.slice(3);
		}
	}

	// 使用皮肤
	if (lib.config.skin?.[realName]) {
		return lib.config.skin[realName][1];
	}

	// 检查武将自定义图片
	if (nameinfo?.img) {
		return nameinfo.img;
	}

	// 检查trashBin中的图片配置
	if (nameinfo?.trashBin) {
		for (const value of nameinfo.trashBin) {
			if (value.startsWith("img:")) return value.slice(4);
			if (value.startsWith("ext:")) return value.replace(/^ext:/, "extension/");
		}
	}

	// 优先扩展lihui立绘目录
	const lihuiPath = `${lib.assetURL}extension/十周年UI/image/character/lihui/${realName}.jpg`;
	if (await checkImageExists(lihuiPath)) {
		return lihuiPath;
	}

	// 其次露头图
	const outcropStyle = getOutcropStyle();
	if (outcropStyle !== "off") {
		const outcropPath = getOutcropImagePath(realName, outcropStyle);
		if (outcropPath && (await checkImageExists(outcropPath))) {
			return outcropPath;
		}
	}

	// 最后都没有扔给本体处理
	return `${lib.assetURL}image/character/${realName}.jpg`;
}

/**
 * 加载角色图片
 * @param {string} src - 图片路径
 * @param {Object} player - 玩家对象(用于获取备用图片)
 * @param {string} characterName - 武将名称
 * @returns {Promise<HTMLImageElement>} 加载完成的图片元素
 */
function loadImage(src, player, characterName) {
	return new Promise((resolve, reject) => {
		if (!src) {
			reject(new Error("图片路径为空"));
			return;
		}

		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = async () => {
			const fallback = await getFallbackSrc(src, player, characterName);
			if (fallback && fallback !== src) {
				img.onload = () => resolve(img);
				img.onerror = () => reject(new Error("图片加载失败"));
				img.src = fallback;
			} else {
				reject(new Error("图片加载失败"));
			}
		};
		img.src = src.startsWith("http") || src.startsWith("data:") ? src : `${lib.assetURL}${src.replace(lib.assetURL, "")}`;
	});
}

/**
 * 获取备用图片路径
 * @param {string} src - 原图片路径
 * @param {Object} player - 玩家对象
 * @param {string} characterName - 武将名称
 * @returns {Promise<string>} 备用图片路径
 */
async function getFallbackSrc(src, player, characterName) {
	return getDefaultAvatar(player);
}

/**
 * 加载势力背景图
 * @param {string} camp - 势力名称
 * @returns {Promise<HTMLImageElement>} 加载完成的背景图片
 */
function loadBgImage(camp) {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => {
			img.onerror = () => reject(new Error("势力背景加载失败"));
			img.src = `${decadeUIPath}image/ui/misc/bg_xianding_qun.png`;
		};
		img.src = `${decadeUIPath}image/ui/misc/bg_xianding_${camp}.png`;
	});
}

// effect_xianding 使用 Spine 3.6。仅替换当前骨骼的附件，不改动共享图集。
function setAttachment(skeleton, slotName, img, manager, textures) {
	const attachment = skeleton.findSlot(slotName).getAttachment();
	const region = new window.tl_spine_36.TextureAtlasRegion();
	region.texture = manager.textureLoader(img);
	textures.push(region.texture);
	region.width = region.originalWidth = img.width;
	region.height = region.originalHeight = img.height;
	region.u2 = region.v2 = 1;
	region.renderObject = region;

	const scale = slotName === "wujiang" ? Math.min(CONFIG.SKILL_MAX_W / region.width, CONFIG.SKILL_MAX_H / region.height) : 1;
	attachment.width = region.width * scale;
	attachment.height = region.height * scale;
	attachment.setRegion(region);
	attachment.updateOffset();
}

/**
 * 创建技能UI元素
 * @param {string} skillName - 技能名称
 * @param {string} playerName - 玩家显示名
 * @param {number} spriteScale - 精灵缩放比例
 * @returns {HTMLElement[]} 技能名和武将名
 */
function createSkillUI(skillName, playerName, spriteScale) {
	// 技能名
	const skillEl = decadeUI.element.create("skill-name");
	skillEl.innerHTML = skillName;
	skillEl.style.top = `calc(50% + ${CONFIG.SKILL_NAME_Y * spriteScale}px)`;

	// 武将名
	const nameEl = decadeUI.element.create("general-name");
	nameEl.innerHTML = playerName;

	const styles = {
		...GENERAL_NAME_STYLE,
		right: `calc(50% - ${CONFIG.GENERAL_X * spriteScale}px)`,
		top: `calc(50% - ${CONFIG.GENERAL_Y * spriteScale}px)`,
	};

	nameEl.style.cssText = Object.entries(styles)
		.map(([k, v]) => `${toKebab(k)}: ${v}`)
		.join("; ");

	ui.arena.appendChild(skillEl);
	ui.arena.appendChild(nameEl);

	skillEl.removeSelf(CONFIG.EFFECT_DURATION);
	nameEl.removeSelf(CONFIG.EFFECT_DURATION);
	return [skillEl, nameEl];
}
