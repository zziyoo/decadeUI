"use strict";

/**
 * @fileoverview 击杀特效模块，处理玩家击杀时的视觉效果
 */

import { lib, game, ui, get, ai, _status } from "noname";
import { CONFIG } from "./config.js";
import { create, isPlayer, getAvatar, randomPosition } from "./utils.js";

/**
 * 播放击杀特效
 * @param {Object} source - 击杀者玩家对象
 * @param {Object} target - 被击杀者玩家对象
 * @returns {void}
 * @throws {Error} 当source或target不是有效玩家对象时
 */
export function playKillEffect(source, target) {
	if (!isPlayer(source) || !isPlayer(target)) {
		throw new Error("source和target必须是有效的玩家对象");
	}
	if (source === target || source.isUnseen() || target.isUnseen()) return;

	const srcAvatar = getAvatar(source, source.isUnseen(0));
	const tgtAvatar = getAvatar(target, target.isUnseen(0));

	// 创建特效容器
	const effect = create("effect-window", null, {
		backgroundColor: "rgba(0,0,0,0.7)",
		transition: "all 4s",
		// 处理区卡牌为 10，共享全屏 Spine 画布为 12。
		zIndex: 11,
	});

	// 击杀者
	const killerWrapper = create("killer-warpper", effect);
	killerWrapper.killer = create("killer", killerWrapper);
	killerWrapper.killer.style.backgroundImage = srcAvatar.style.backgroundImage;

	// 被击杀者
	const victim = create("victim", effect);
	victim.back = create("back", victim);
	victim.back.part1 = create("part1", victim.back);
	victim.back.part2 = create("part2", victim.back);
	const victimImg = tgtAvatar.style.backgroundImage;
	victim.back.part1.style.backgroundImage = victimImg;
	victim.back.part2.style.backgroundImage = victimImg;

	// 播放音效
	game.playAudio("../extension", decadeUI.extensionName, "audio/kill_effect_sound.mp3");

	// 共享动画支持懒加载。首播时 bounds 尚未缓存并不代表资源缺失。
	// 以实际视觉容器宽度缩放，由渲染器只补一次 DPR；不使用 backing pixels，
	// 也不用临时改共享画布层级（每帧同步样式会覆盖，连续击杀还会互相干扰）。
	ui.window.appendChild(effect);
	ui.refresh(effect);
	const anim = decadeUI.animation;
	let fallbackStarted = false;
	const fallback = () => {
		if (fallbackStarted || !effect.isConnected) return;
		fallbackStarted = true;
		fallbackKillEffect(effect, victim);
	};
	let handle;
	if (anim?.gl && anim.renderer && anim.playSpine) {
		try {
			handle = anim.playSpine({
				name: "effect_jisha1",
				onready(node) {
					const scale = (node._containerRect?.width / node.bounds?.size?.x) * CONFIG.KILL_SCALE;
					if (!Number.isFinite(scale) || scale <= 0) throw new Error("击杀特效尺寸无效");
					node._scaleWithDocumentZoom = false;
					node.scale = node.scaleX = node.scaleY = scale;
				},
				onerror: fallback,
			});
		} catch (error) {
			console.warn("[effect_jisha1] 播放失败", error);
		}
	}
	if (handle) {
		// 关闭特效时取消可能仍在加载的节点；不影响其他共享画布动画。
		setTimeout(() => anim.stopSpine?.(handle), CONFIG.KILL_CLOSE);
	} else {
		fallback();
	}

	decadeUI.delay(CONFIG.KILL_DELAY);
	effect.style.backgroundColor = "rgba(0,0,0,0)";
	effect.close(CONFIG.KILL_CLOSE);
}

/**
 * 降级击杀特效(无Spine时)
 * @param {HTMLElement} effect - 特效容器元素
 * @param {HTMLElement} victim - 被击杀者元素
 * @returns {void}
 */
function fallbackKillEffect(effect, victim) {
	create("li-big", effect);

	victim.rout = create("rout", victim);
	victim.rout2 = create("rout", victim);
	victim.rout.innerHTML = "破敌";
	victim.rout2.innerHTML = "破敌";
	victim.rout2.classList.add("shadow");

	// 随机光效
	const height = ui.window.offsetHeight;
	for (let i = 0; i < CONFIG.KILL_LIGHT_COUNT; i++) {
		const { x, y, scale } = randomPosition(height);
		setTimeout(
			() => {
				const light = create("li", effect);
				light.style.transform = `translate(${x}, ${y}) scale(${scale})`;
			},
			decadeUI.getRandom(50, 300)
		);
	}
}
