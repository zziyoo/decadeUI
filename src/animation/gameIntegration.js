import { AnimationPlayer } from "./AnimationPlayer.js";
import { AnimationPlayerPool, PendingCardAnimation } from "./AnimationPlayerPool.js";
import { SharedAnimationPlayer } from "./SharedAnimationPlayer.js";
import { assetList } from "./configs/assetList.js";
import { initSkillAnimations } from "./initAnimations.js";
import { APNode } from "./APNode.js";
import { TimeStep } from "./TimeStep.js";
import { CubicBezierEase } from "./easing.js";
import { lerp, observeSize, throttle } from "./utils.js";
import { BUILT_ID, DynamicPlayer, DynamicWorkers } from "./DynamicPlayer.js";
import { applyDynamicBackgroundConfig, createDynamicBackgroundController } from "./backgroundAnimation.js";

const LOAD_NOW = 0;
const LOAD_ARENA_READY = 1;
const LOAD_IDLE = 2;
const LOAD_IDLE_WITH_CAP = 3;

const assetLoadStage = {
	effect_youxikaishi: LOAD_NOW,
	effect_youxikaishi_shousha: LOAD_NOW,
	effect_loseHp: LOAD_NOW,
	aar_chupaizhishiX: LOAD_ARENA_READY,
	aar_chupaizhishi: LOAD_ARENA_READY,
	SF_xuanzhong_eff_jiangjun: LOAD_ARENA_READY,
	SF_xuanzhong_eff_weijiangjun: LOAD_ARENA_READY,
	SF_xuanzhong_eff_cheqijiangjun: LOAD_ARENA_READY,
	SF_xuanzhong_eff_biaoqijiangjun: LOAD_ARENA_READY,
	SF_xuanzhong_eff_dajiangjun: LOAD_ARENA_READY,
	SF_xuanzhong_eff_dasima: LOAD_ARENA_READY,
	"globaltexiao/huifushuzi/shuzi2": LOAD_ARENA_READY,
	"globaltexiao/shanghaishuzi/shuzi": LOAD_ARENA_READY,
	"globaltexiao/shanghaishuzi/SZN_shuzi": LOAD_ARENA_READY,
};

function isAnimationDebugEnabled(...keys) {
	const flag = globalThis.window?.decadeUIAnimationDebug ?? globalThis.window?.dcdAnimDebug;
	if (flag === true) return true;
	const list = Array.isArray(flag) ? flag : [flag];
	return keys.flat().some(key => key && list.includes(key));
}

function getDebugZoomSnapshot() {
	const bodyZoom = typeof window != "undefined" ? parseFloat(window.getComputedStyle(document.body).zoom) : NaN;
	return {
		gameZoom: globalThis.game?.documentZoom,
		windowZoom: globalThis.window?.documentZoom,
		bodyZoom: Number.isFinite(bodyZoom) && bodyZoom > 0 ? bodyZoom : 1,
		devicePixelRatio: globalThis.window?.devicePixelRatio,
	};
}

function safeDebugString(payload) {
	try {
		return JSON.stringify(payload);
	} catch (error) {
		return String(error?.message || error);
	}
}

function pushAnimationDebug(type, payload) {
	const history = (globalThis.window.dcdAnimDebugHistory ||= []);
	history.push({ type, time: Date.now(), payload });
	if (history.length > 80) history.splice(0, history.length - 80);
}

function exposeNewDuilibCompat() {
	if (typeof globalThis == "undefined") return;
	const compat = globalThis.newDuilib || {};
	const fallback = {
		throttle,
		observeSize,
		lerp,
		CubicBezierEase,
		TimeStep,
		APNode,
		AnimationPlayer,
		AnimationPlayerPool,
		DynamicPlayer,
		DynamicWorkers,
	};
	// 皮肤切换可能已经创建了完整的播放器与活跃 Worker；兼容入口只补缺失属性。
	for (const [key, value] of Object.entries(fallback)) {
		if (!(key in compat)) compat[key] = value;
	}
	if (!Number.isFinite(compat.BUILT_ID)) compat.BUILT_ID = BUILT_ID;
	globalThis.newDuilib = compat;
	if (!globalThis.duilib) globalThis.duilib = compat;
}

function setupGameAnimation(lib, game, ui, get, ai, _status) {
	exposeNewDuilibCompat();
	decadeUI.animation = (() => {
		const animation = new SharedAnimationPlayer(decadeUIPath + "assets/animation/");
		// 卡牌动画恢复旧版独立 Canvas 池，使 Canvas 作为 card 子节点直接
		// 继承其 CSS transform/transition；player 与全屏特效仍使用共享层。
		animation.cap = new AnimationPlayerPool(4, decadeUIPath + "assets/animation/", "decadeUI.animation.card");
		decadeUI.bodySensor.addListener(() => animation.renderer.resized = false, true);
		if (!animation.gl) {
			initSkillAnimations(animation);
			return animation;
		}

		const basePlaySpine = animation.playSpine;
		const baseStopSpine = animation.stopSpine;
		const baseStopSpineAll = animation.stopSpineAll;
		const baseCapPlaySpineTo = animation.cap.playSpineTo;
		const getFileType = name => assetList.find(asset => asset.name === name)?.fileType || "skel";
		const capHasSpine = name => animation.cap.hasSpine?.(name);

		animation.playSpine = function (sprite, position) {
			if (!sprite) return;
			const name = typeof sprite == "string" ? sprite : sprite.name;
			if (!name) return basePlaySpine.call(this, sprite, position);
			const parent = position?.parent;
			if (parent instanceof HTMLElement && parent.classList.contains("card")) {
				const cardPosition = { ...position };
				delete cardPosition.parent;
				return animation.cap.playSpineTo(parent, sprite, cardPosition);
			}
			if (isAnimationDebugEnabled("play", name)) {
				const payload = {
					stage: "gameIntegration.playSpine",
					name,
					spriteScale: typeof sprite == "string" ? undefined : sprite.scale,
					positionScale: position?.scale,
					hasSpine: this.hasSpine(name),
					canvas: this.canvas
						? {
								width: this.canvas.width,
								height: this.canvas.height,
								clientWidth: this.canvas.clientWidth,
								clientHeight: this.canvas.clientHeight,
								rect: this.canvas.getBoundingClientRect
									? {
											width: this.canvas.getBoundingClientRect().width,
											height: this.canvas.getBoundingClientRect().height,
									  }
									: null,
						  }
						: null,
					zoom: getDebugZoomSnapshot(),
				};
				pushAnimationDebug("play-entry", payload);
				console.warn("[DCD-ANIM play-entry]", safeDebugString(payload));
			}
			// 先返回可停止的句柄，资源去重和加载由共享渲染器处理。
			const data = typeof sprite === "string" ? { name } : { ...sprite };
			if (!data.skelType && !data.json) data.skelType = getFileType(name);
			return basePlaySpine.call(this, data, position);
		};
		animation.stopSpine = function (handle) {
			if (handle instanceof PendingCardAnimation) return handle.stop();
			if (handle instanceof APNode) {
				const player = animation.cap.animations.find(ap => ap.nodes.includes(handle));
				return player?.stopSpine(handle) ?? null;
			}
			return baseStopSpine.call(this, handle);
		};
		animation.stopSpineAll = function () {
			animation.cap.stopSpineAll();
			return baseStopSpineAll.call(this);
		};
		animation.cap.playSpineTo = function (node, sprite, position) {
			if (!sprite) return;
			const name = typeof sprite == "string" ? sprite : sprite.name;
			const isCard = node instanceof HTMLElement && node.classList.contains("card");
			if (!isCard) {
				return animation.playSpine(sprite, { ...(position || {}), parent: node });
			}
			if (!name) return baseCapPlaySpineTo.call(this, node, sprite, position);
			if (isAnimationDebugEnabled("play", name, "cap")) {
				const payload = {
					stage: "gameIntegration.cap.playSpineTo",
					name,
					spriteScale: typeof sprite == "string" ? undefined : sprite.scale,
					positionScale: position?.scale,
					hasSpine: capHasSpine(name),
					targetClass: String(node?.className || ""),
					zoom: getDebugZoomSnapshot(),
				};
				pushAnimationDebug("cap-play-entry", payload);
				console.warn("[DCD-ANIM cap-play-entry]", safeDebugString(payload));
			}
			if (!capHasSpine(name)) animation.cap.loadSpine(name, sprite.skelType || (sprite.json ? "json" : getFileType(name)));
			return baseCapPlaySpineTo.call(this, node, sprite, position);
		};

		const groupedAssets = [[], [], [], []];
		assetList.forEach(asset => groupedAssets[assetLoadStage[asset.name] ?? LOAD_IDLE].push(asset));
		// 共享渲染器的资源缓存有上限（超限按加载顺序驱逐最旧的）。空闲预加载不能把缓存塞满，
		// 否则最先预加载的关键资源（开局、扣血、出牌指示等）会被后面的资源挤掉，预加载也就白做了。
		const isAssetBudgetExhausted = reserve => {
			const renderer = animation.renderer;
			if (!reserve || !renderer?._assetLoadOrder || !renderer._maxLoadedAssets) return false;
			return renderer._assetLoadOrder.length >= renderer._maxLoadedAssets - reserve;
		};
		const preload = (assets, limit, reserve = 0) => {
			const queue = [...assets];
			const next = () => {
				while (queue.length) {
					if (isAssetBudgetExhausted(reserve)) {
						queue.length = 0;
						return;
					}
					const asset = queue.shift();
					const player = asset.follow ? animation.cap : animation;
					if (player.hasSpine(asset.name)) continue;
					player.loadSpine(asset.name, asset.fileType || "skel", next, next);
					break;
				}
			};
			for (let i = 0; i < limit; i++) next();
		};

		preload(groupedAssets[LOAD_NOW], 2);
		lib.arenaReady.push(() => {
			setTimeout(() => preload(groupedAssets[LOAD_ARENA_READY], 2), 500);
			// 预留 8 个缓存位给运行时按需加载的资源
			const loadIdle = () => preload([...groupedAssets[LOAD_IDLE], ...groupedAssets[LOAD_IDLE_WITH_CAP]], 2, 8);
			window.requestIdleCallback ? requestIdleCallback(loadIdle, { timeout: 8000 }) : setTimeout(loadIdle, 3000);
		});
		initSkillAnimations(animation);
		return animation;
	})();
	// 对外统一播放入口：普通 Spine 始终进入全屏特效层 decadeUI-canvas；
	// 动态皮肤则由 decadeUI.playDynamic/player.playDynamic 进入独立动皮层。
	decadeUI.playSpine = (sprite, position) => decadeUI.animation.playSpine(sprite, position);
	decadeUI.loopSpine = (sprite, position) => decadeUI.animation.loopSpine(sprite, position);
	decadeUI.stopSpine = handle => decadeUI.animation.stopSpine(handle);
	decadeUI.stopSpineAll = () => decadeUI.animation.stopSpineAll();
	decadeUI.backgroundAnimation = createDynamicBackgroundController();
	applyDynamicBackgroundConfig(lib.config.extension_十周年UI_dynamicBackground);
	exposeNewDuilibCompat();
	window.dcdAnim = decadeUI.animation;
	window.dcdBackAnim = decadeUI.backgroundAnimation;
	window.game = game;
	window.get = get;
	window.ui = ui;
	window._status = _status;
}

if (typeof window != "undefined" && window.decadeModule) {
	window.decadeModule.import((lib, game, ui, get, ai, _status) => {
		setupGameAnimation(lib, game, ui, get, 0, _status);
	});
}

export { setupGameAnimation };
