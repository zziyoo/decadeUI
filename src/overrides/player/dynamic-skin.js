import { lib, game, _status } from "noname";
import "../../animation/utils.js";
import { cloneSkinConfig, getDynamicSkinChoice } from "../../config/dynamicSkinPreference.js";
import { canPlayDynamic, getSharedDynamicRenderer, isDynamicSkinEnabled } from "../../animation/SharedDynamicPlayer.js";
import { applyGroupCapImage } from "../../../ui/character/skins/shousha.js";
function isExternalPath(path) {
	return /^(?:https?:|file:|data:|blob:|\/)/i.test(path);
}
function resolveDynamicBackground(path) {
	if (!path) return path;
	const prefix = `${window.decadeUIPath || ""}assets/dynamic/`;
	return isExternalPath(path) || path.startsWith(prefix) ? path : `${prefix}${path}`;
}
function getDynamicBackgroundNode(player, isDeputy) {
	if (!player?.$dynamicWrap) return;
	const className = isDeputy ? "deputy-bg" : "primary-bg";
	let node = player.$dynamicWrap.querySelector(`:scope > .${className}`);
	if (!node) {
		node = document.createElement("div");
		node.className = className;
		player.$dynamicWrap.appendChild(node);
	}
	return node;
}
function applyDynamicBackground(player, background, isDeputy) {
	const node = getDynamicBackgroundNode(player, isDeputy);
	if (!node) return;
	background ? (node.style.backgroundImage = `url("${resolveDynamicBackground(background)}")`) : node.style.removeProperty("background-image");
}
function pickDynamicSkinName(skins) {
	const names = Object.keys(skins || {});
	return names.length ? names[0] : null;
}
function normalizeLegacyDynamicSkin(skin, ignoreClip) {
	if ("string" == typeof skin) return { name: skin, loop: true };
	const data = { ...(skin || {}) };
	const legacyPlayer = data.player && data.player !== data ? data.player : null;
	if (legacyPlayer) {
		if (!data.name && legacyPlayer.name) data.name = legacyPlayer.name;
		if (!data.beijing && legacyPlayer.beijing) data.beijing = { ...legacyPlayer.beijing };
		if (!data.qianjing && legacyPlayer.qianjing) data.qianjing = { ...legacyPlayer.qianjing };
		if (!data.background && legacyPlayer.background) data.background = legacyPlayer.background;
	}
	if (!data.beijing && data.dynamicBackground) {
		data.beijing = "string" == typeof data.dynamicBackground ? { name: data.dynamicBackground, loop: true } : { ...data.dynamicBackground, loop: data.dynamicBackground.loop ?? true };
	}
	if (data.beijing && data.beijing.name && void 0 === data.beijing.loop) data.beijing.loop = true;
	if (data.qianjing && data.qianjing.name && void 0 === data.qianjing.loop) data.qianjing.loop = true;
	data.loop = data.loop ?? true;
	data.speed = data.speed ?? 1;
	if (ignoreClip) data.clipSlots = void 0;
	return data;
}
function playerPlayDynamic(sprite, isDeputy, outcropMask, ignoreClip) {
	if (!canPlayDynamic(this)) return;
	if (sprite === undefined) return console.error("playDynamic: 参数1不能为空");
	isDeputy = isDeputy === true;
	const skin = normalizeLegacyDynamicSkin(sprite, ignoreClip);
	const sharedRenderer = getSharedDynamicRenderer();
	installDynamicSeatCounter();
	if (this.dynamic && !this.dynamic._decadeSharedDynamic) {
		try {
			this.dynamic.stopAll?.();
			this.dynamic.canvas?.remove?.();
		} catch (error) {
			console.warn("[十周年UI] 迁移旧动态皮肤实例时停止旧播放器失败", error);
		}
		this.dynamic = null;
	}
	// 同槽换肤由共享渲染器原位替换，避免先停止最后一槽导致整个实例被销毁。
	if (!sharedRenderer.play(this, skin, isDeputy)) return;
	const state = sharedRenderer.getPlayerState(this);
	this.dynamic = state.api;
	// 千幻旧初始化把手杀样式的露头参数固定为 false；对局必须以十周年总开关为准。
	if (state.ownsRenderer && outcropMask != null) state.api.outcropMask = outcropMask;
	if (!state.counted && this.classList.contains("player") && window.decadeUI) {
		state.counted = true;
		decadeUI.CUR_DYNAMIC = (decadeUI.CUR_DYNAMIC ?? 0) + 1;
	}
	applyDynamicBackground(this, skin.background, isDeputy);
	this.classList.add(isDeputy ? "d-skin2" : "d-skin");
	if (this.node?.cap) applyGroupCapImage(this.node.cap, this.node.campWrap?.dataset?.camp || this.group);
	// 皮肤切换的攻击、出场、特殊动作都依赖这一步完成出框 Worker
	// 的资源预加载。旧播放器在自己的播放生命周期里调用它；共享播放器
	// 必须在统一入口补上，不能分别为 gongji/chuchang 打补丁。
	const skinSwitch = window.skinSwitch;
	if ("function" == typeof skinSwitch?.chukuangPlayerInit) {
		try {
			skinSwitch.chukuangPlayerInit(this, !isDeputy, skin.player || skin);
		} catch (error) {
			console.warn("[十周年UI] 初始化皮肤切换出框播放链失败", error);
		}
	}
}
function playerStopDynamic(primary, deputy) {
	const dynamic = this.dynamic;
	if (!dynamic) return;
	const stopPrimary = primary === true;
	const stopDeputy = deputy === true;
	if (stopPrimary === stopDeputy) {
		dynamic.stopAll();
		dynamic.primary = dynamic.deputy = null;
	} else {
		const slot = stopPrimary ? "primary" : "deputy";
		if (!dynamic[slot]) return;
		dynamic.stop(dynamic[slot]);
		dynamic[slot] = null;
	}
	// 旧播放器没有共享容器的清理回调。
	if (dynamic._decadeSharedDynamic) return;
	if (!dynamic.primary) this.classList.remove("d-skin");
	if (!dynamic.deputy) this.classList.remove("d-skin2");
	if (!dynamic.primary && !dynamic.deputy) {
		this.$dynamicWrap?.remove();
		this.dynamic = null;
	}
}
function playerApplyDynamicSkin() {
	applyDynamicSlots.call(this);
}
function applyDynamicSlots(resume) {
	const i = window.decadeUI;
	// 所有权约定：十周年UI的「动态皮肤」开关是总开关。关闭时（含千幻聆音选择的）动皮一律不启动，
	// 与 onDynamicSkinClick 关闭时停止所有动皮保持一致；开启后才会重新询问千幻聆音。
	if (!isDynamicSkinEnabled() || null === _status.mode) return void this.stopDynamic?.();
	if (this.classList.contains("out")) return void this.stopDynamic?.();
	if (
		((i.CUR_DYNAMIC ??= 0),
		(i.MAX_DYNAMIC ??= Number.POSITIVE_INFINITY),
		!this.dynamic && i.CUR_DYNAMIC >= i.MAX_DYNAMIC)
	)
		return;
	const names = this.doubleAvatar && this.name2 ? [this.name1, this.name2] : [this.name1];
	const qhly = typeof game.qhly_changeDynamicSkin === "function";
	if (qhly) {
		ensureQhlyChangeSkinGuard();
		// 千幻决定选哪张皮（也可以选择静态皮）；只接管最终播放接口。
		defineSharedEntries(this);
		installQhlyDynamicEntries();
	}
	names.forEach((name, a) => {
		const previous = resume?.[a];
		if (!name || (resume && !previous)) return;
		if (qhly) {
			// 5.2.1T 仅从十周年目录读取配置，缺省时会把每位静态武将报为错误。
			if (lib.extensionPack?.千幻聆音?.version === "5.2.1T" && !pickDynamicSkinName(i.dynamicSkin?.[name])) {
				return this.stopDynamic?.(a === 0, a === 1);
			}
			return game.qhly_changeDynamicSkin(this, undefined, name, a === 1, true);
		}
		// 使用播放前的配置，不能再次给已经偏移过的双将坐标叠加偏移。
		if (previous?.name === name && previous.sprite) return this.playDynamic(previous.sprite, a === 1, previous.outcropMask);
		const r = i.dynamicSkin?.[name];
		if (!r) return;
		const o = getDynamicSkinChoice(name, r);
		if (!o) return this.stopDynamic?.(a === 0, a === 1);
		const s = cloneSkinConfig(r[o], o);
		if (!s?.name) return;
		// 与初始化、选择器使用同一份完整配置，交给 playDynamic 规范化新旧字段。
		const player = s.player || s;
		this.playDynamic({
			...s,
			loop: true,
			loopCount: -1,
			player: s._transform === undefined ? player : { ...player, _transform: s._transform },
		}, a === 1);
	});
}
let qhlyNativePlay, qhlyNativeStop;
function isQhlyBigAvatar(target) {
	// lib.element.player can itself inherit DOM getters but has no native Element receiver.
	if (!target || target === lib.element?.player || !(target instanceof Element)) return false;
	return target.classList.contains("qh-isBigAvatar") && !game.players?.includes(target) && !game.dead?.includes(target);
}
function qhlyPlayEntry(...args) {
	if (isQhlyBigAvatar(this) && qhlyNativePlay && qhlyNativeStop) {
		// 全屏大图由千幻自己的 400%×223% 画布布局、配额及休眠逻辑管理。
		if (lib.config.qhly_fullscreenDynamic) {
			if (this.dynamic?._decadeSharedDynamic) playerStopDynamic.call(this);
			return qhlyNativePlay.apply(this, args);
		}
		if (this.dynamic && !this.dynamic._decadeSharedDynamic) qhlyNativeStop.call(this);
	}
	return playerPlayDynamic.apply(this, args);
}
function qhlyStopEntry(...args) {
	// 即使全屏设置已关闭，也必须交还仍存活的千幻实例给它原来的销毁入口。
	if (isQhlyBigAvatar(this) && this.dynamic && !this.dynamic._decadeSharedDynamic && qhlyNativeStop) {
		return qhlyNativeStop.apply(this, args);
	}
	return playerStopDynamic.apply(this, args);
}
function installQhlyDynamicEntries() {
	const play = lib.qhly_playdynamic, stop = lib.qhly_stopdynamic;
	if (typeof play === "function" && play !== playerPlayDynamic && play !== qhlyPlayEntry) qhlyNativePlay = play;
	if (typeof stop === "function" && stop !== playerStopDynamic && stop !== qhlyStopEntry) qhlyNativeStop = stop;
	lib.qhly_playdynamic = qhlyNativePlay && qhlyNativeStop ? qhlyPlayEntry : playerPlayDynamic;
	lib.qhly_stopdynamic = qhlyNativePlay && qhlyNativeStop ? qhlyStopEntry : playerStopDynamic;
}
function defineSharedEntries(target) {
	if (!target) return;
	const ownPreview = isQhlyBigAvatar(target) && qhlyNativePlay && qhlyNativeStop;
	for (const [key, value] of [["playDynamic", ownPreview ? qhlyPlayEntry : playerPlayDynamic], ["stopDynamic", ownPreview ? qhlyStopEntry : playerStopDynamic]]) {
		const descriptor = Object.getOwnPropertyDescriptor(target, key);
		if (target[key] === value || descriptor?.configurable === false) continue;
		Object.defineProperty(target, key, {
			configurable: true,
			enumerable: true,
			writable: true,
			value,
		});
	}
}
// 千幻新动皮分支会自行 CUR_DYNAMIC++；共享播放入口已计数。
// 只统计实际存活的共享席位及尚未迁移的旧对局播放器，独立预览不占席位。
function countDynamicSeats() {
	const shared = getSharedDynamicRenderer();
	const counted = new Set([...shared.activeStates].filter(state => state.counted).map(state => state.player));
	for (const player of [...(game.players || []), ...(game.dead || [])]) {
		if (player?.dynamic && !player.dynamic._decadeSharedDynamic && (player.dynamic.primary || player.dynamic.deputy)) counted.add(player);
	}
	return counted.size;
}
// 旧千幻 init/reinit 直接对 CUR_DYNAMIC 增减，不经过换肤守卫。
// 由活跃实例推导席位数，兼容外部旧写入但不允许重复增减污染预算。
function installDynamicSeatCounter() {
	const dui = window.decadeUI;
	if (!dui) return;
	const descriptor = Object.getOwnPropertyDescriptor(dui, "CUR_DYNAMIC");
	if (descriptor?.get === countDynamicSeats || descriptor?.configurable === false) return;
	Object.defineProperty(dui, "CUR_DYNAMIC", {
		configurable: true, enumerable: true, get: countDynamicSeats, set() {},
	});
}
function reconcileDynamicCount() {
	installDynamicSeatCounter();
	const dui = window.decadeUI;
	if (dui && Object.getOwnPropertyDescriptor(dui, "CUR_DYNAMIC")?.get !== countDynamicSeats) {
		dui.CUR_DYNAMIC = countDynamicSeats();
	}
}
function ensureQhlyChangeSkinGuard() {
	const changeSkin = game.qhly_changeDynamicSkin;
	if (typeof changeSkin === "function") installQhlyDynamicEntries();
	if (typeof changeSkin === "function" && !changeSkin._decadeGuarded) {
		const guarded = function (target, ...args) {
			if (!isDynamicSkinEnabled() && (typeof target === "string" || !canPlayDynamic(target))) return;
			// 独立预览可能缓存了初始化前的旧播放闭包。与对局使用同一入口，
			// 但预览画布保持在自己的 DOM 层级。
			if (target instanceof Element) defineSharedEntries(target);
			try { return changeSkin.call(this, target, ...args); }
			finally { reconcileDynamicCount(); }
		};
		guarded._decadeGuarded = true;
		game.qhly_changeDynamicSkin = guarded;
	}
}
function setupDynamicSkinOutHook() {
	installDynamicSeatCounter();
	const suspended = new WeakMap();
	const proto = lib.element.player;
	const originalOut = proto.out;
	const originalIn = proto.in;
	proto.out = function (...args) {
		const wasOut = this.classList.contains("out");
		const result = originalOut.apply(this, args);
		if (!wasOut && this.dynamic && this.classList.contains("out")) {
			const state = getSharedDynamicRenderer().playerStates.get(this);
			const slots = ["primary", "deputy"].map((slot, index) => this.dynamic?.[slot] && {
				name: index ? this.name2 : this.name1,
				sprite: state?.records[slot]?.sourceSprite,
				outcropMask: state?.outcropMask,
			});
			if (slots.some(Boolean)) suspended.set(this, slots);
			this.stopDynamic?.();
		}
		return result;
	};
	if (typeof originalIn === "function") proto.in = function (...args) {
		const result = originalIn.apply(this, args);
		const slots = suspended.get(this);
		if (slots && !this.classList.contains("out")) {
			suspended.delete(this);
			applyDynamicSlots.call(this, slots);
		}
		return result;
	};

	// 千幻聆音会在 arenaReady 中把 playDynamic/stopDynamic 以及现有玩家
	// 实例重新定义为它自己的逐 Canvas 旧播放器。等所有 arenaReady 回调
	// 执行完后恢复统一入口：千幻仍可选择皮肤、整理配置，但最终播放状态、
	// renderer 消息和 Canvas 必须由十周年UI共享播放器持有。
	const restoreSharedDynamicEntry = () => {
		// 千幻普通预览进入共享入口；明确开启全屏的大头像保留千幻原播放器，
		// 避免接管其画布布局、Worker 配额和完整销毁协议。
		installQhlyDynamicEntries();
		// 千幻 5.2.1T 在调用 playDynamic 后会直接操作 dynamic 和 $dynamicWrap。
		// 关闭时在它开始换肤前返回，避免对未创建的槽位继续写入背景。
		ensureQhlyChangeSkinGuard();
		defineSharedEntries(lib.element.player);
		for (const player of game.players || []) {
			const oldDynamic = player.dynamic;
			const primary = oldDynamic && !oldDynamic._decadeSharedDynamic ? oldDynamic.primary : null;
			const deputy = oldDynamic && !oldDynamic._decadeSharedDynamic ? oldDynamic.deputy : null;
			defineSharedEntries(player);
			// 千幻可能已在本回调之前创建并播放了旧逐 Canvas 动皮；只恢复
			// 函数还不够，要把当前正在播放的配置一并迁移到共享播放器。
			if (primary || deputy) {
				try {
					oldDynamic.stopAll?.();
					oldDynamic.canvas?.remove?.();
				} catch (error) {
					console.warn("[十周年UI] 停止千幻旧动皮播放器失败", error);
				}
				player.dynamic = null;
				if (!isDynamicSkinEnabled()) {
					player.classList.remove("d-skin", "d-skin2");
					player.$dynamicWrap?.remove();
					continue;
				}
				if (primary) playerPlayDynamic.call(player, primary.player || primary, false);
				if (deputy) playerPlayDynamic.call(player, deputy.player || deputy, true);
			}
		}
		reconcileDynamicCount();
	};
	lib.arenaReady?.push?.(() => setTimeout(restoreSharedDynamicEntry, 0));
}
export { playerApplyDynamicSkin, playerPlayDynamic, playerStopDynamic, setupDynamicSkinOutHook };
