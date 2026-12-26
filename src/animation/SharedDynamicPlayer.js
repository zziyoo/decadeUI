import { SpineRenderer, ImageNode } from "./SpineRenderer.js";
import { SpineMask } from "./SpineMask.js";
import { dynamicCanvasLayers } from "./containerConfig.js";
import { lib, game, ui } from "noname";

let sharedDynamicRenderer;
let builtId = 0;
let legacyDynamicId = 0;

export function isDynamicSkinEnabled() {
	const value = window.decadeUI?.config?.dynamicSkin;
	return value === true || value === "on";
}

// 对局共享画布，独立预览必须处于预览节点自己的层叠上下文。
function isBattleTarget(target) {
	return target?.classList?.contains("player") || game.players?.includes(target) || game.dead?.includes(target) || lib.element?.player?.isPrototypeOf?.(target);
}
export function canPlayDynamic(target) {
	return isDynamicSkinEnabled() || !isBattleTarget(target);
}

export function isDynamicSlotHidden(player, deputy) {
	if (!player || player === game.me || (game.me && player._trueMe === game.me)) return false;
	const key = deputy ? "unseen2" : "unseen";
	return (player.isUnseen?.(deputy ? 1 : 0) || player.classList?.contains(key)) && !player.classList?.contains(key + "_show");
}

function isDynamicZoomCompatibilityEnabled() {
	const value = lib.config.extension_十周年UI_dynamicSkinZoomCompat;
	return value === true || value === "on";
}

const DESIGN_WIDTH = 130;
const DESIGN_HEIGHT = DESIGN_WIDTH * 1.35;
// Legacy player1/3–7 canvas was 200 CSS px high; player2 (手杀) was 188.
const outcropConfigs = {
	shizhounian: { canvasHeight: 200, extraTopRatio: 12 / 180 },
	shousha: { canvasHeight: 188, extraTopRatio: 12 / 180 },
};

function getSharedDynamicRenderer() {
	if (!sharedDynamicRenderer) sharedDynamicRenderer = new SharedDynamicRenderer();
	return sharedDynamicRenderer;
}

function isExternalPath(path) {
	return /^(?:https?:|file:|data:|blob:|\/)/i.test(path);
}

function cloneSprite(sprite) {
	if ("string" == typeof sprite) return { name: sprite };
	return { ...(sprite || {}) };
}

// 旧编辑器的 POSITION 回执要求 x/y 为数值二元组，scale/angle 为有限数。
function editablePosition(value, fallback = 0.5) {
	if (Array.isArray(value)) return [Number.isFinite(value[0]) ? value[0] : 0, Number.isFinite(value[1]) ? value[1] : fallback];
	return [0, Number.isFinite(value) ? value : fallback];
}

function getEditableLayer(record, mode) {
	if (!record) return null;
	const handle = record.handle;
	const player = handle.player || handle;
	const background = mode === "beijing";
	if (mode && mode !== "daiji" && !background) return null;
	const config = background ? (handle.beijing || player.beijing) : handle;
	if (!config || typeof config !== "object") return null;
	const node = record.nodes.find(n => !!(n._decadeDynamicLayer === "background") === background);
	return { config, player, node, background };
}

function getEditablePosition({ config, node }) {
	const scale = node?.scale ?? config.scale;
	return {
		x: editablePosition(node?._origMeta?.x ?? config.x),
		y: editablePosition(node?._origMeta?.y ?? config.y),
		scale: Number.isFinite(scale) ? scale : Array.isArray(scale) ? Math.max(Number.isFinite(scale[0]) ? scale[0] : 1, Number.isFinite(scale[1]) ? scale[1] : 1) : 1,
		angle: Number.isFinite(node?.angle) ? node.angle : Number.isFinite(config.angle ?? config.rotation) ? (config.angle ?? config.rotation) : 0,
	};
}

function getDynamicAlphaMeta(sprite) {
	// 旧动皮的布尔 alpha 只决定是否预乘，不是人物或背景透明度。
	return {
		alpha: typeof sprite.alpha === "boolean" ? sprite.alpha : undefined,
		opacity: sprite.opacity ?? (Number.isFinite(sprite.alpha) ? sprite.alpha : 1),
	};
}

function applyDoubleAvatarOffset(sprite, isDeputy) {
	const result = { ...sprite };
	if (Array.isArray(result.x)) {
		result.x = [...result.x];
		result.x[1] += isDeputy ? 0.25 : -0.25;
	} else if (void 0 === result.x) {
		result.x = [0, isDeputy ? 0.75 : 0.25];
	} else {
		result.x = [result.x, isDeputy ? 0.25 : -0.25];
	}
	return result;
}

// 出框 Worker 临时接管人物动作；对局里的独立背景仍属于原武将牌。
function isDynamicLayerVisible(state, record, background) {
	return !record.hidden && (!record.legacyHidden || (background && !state.ownsRenderer));
}

// 共用手杀实际圆弧边界，不能用整个武将牌宽度定位帽框。
// DOM 的 CSS 像素与共享画布的视觉像素不同（文档缩放/布局变换）。
function syncMobileCap(state, rect) {
	const player = state.player, cap = player.node?.cap;
	if (!cap?.style?.setProperty || state.ownsRenderer || !getDynamicOutcropConfig(state.outcropMask) || getCurrentUiStyle() !== "off") return;
	const bounds = getVisualRect(player);
	const width = player.offsetWidth || player.clientWidth, height = player.offsetHeight || player.clientHeight;
	if (!width || !height || !bounds.width || !bounds.height) return;
	const sx = bounds.width / width, sy = bounds.height / height;
	// cap_*.png 的原图为 172×50，圆弧内缘顶点约在第 6 行。
	// 不能让贴图顶边直接贴遮罩顶边，否则中段/左半边会被人物盖住。
	const x = (rect.left - bounds.left) / sx - (player.clientLeft || 0) - 1;
	const w = rect.width / sx + 2;
	const h = w * 50 / 172;
	const y = (rect.top - bounds.top) / sy - (player.clientTop || 0) - 1 - w * 6 / 172;
	const key = `${x.toFixed(3)}|${y.toFixed(3)}|${w.toFixed(3)}|${h.toFixed(3)}`;
	if (cap._decadeCapGeometryKey === key) return;
	cap._decadeCapGeometryKey = key;
	cap.style.setProperty("--decade-cap-x", `${x.toFixed(3)}px`);
	cap.style.setProperty("--decade-cap-y", `${y.toFixed(3)}px`);
	cap.style.setProperty("--decade-cap-width", `${w.toFixed(3)}px`);
	cap.style.setProperty("--decade-cap-height", `${h.toFixed(3)}px`);
}

function getDynamicOutcropConfig(style) {
	if (!style || style === "off") return null;
	return getCurrentUiStyle() === "off" ? outcropConfigs.shousha : outcropConfigs.shizhounian;
}

function getCurrentUiStyle() {
	return window.decadeUI?.config?.newDecadeStyle ?? window.lib?.config?.extension_十周年UI_newDecadeStyle ?? "on";
}

function getDocumentZoom() {
	const gameZoom = game?.documentZoom;
	if (Number.isFinite(gameZoom) && gameZoom > 0) return gameZoom;
	const windowZoom = window.documentZoom;
	if (Number.isFinite(windowZoom) && windowZoom > 0) return windowZoom;
	const bodyZoom = parseFloat(window.getComputedStyle(document.body).zoom);
	if (Number.isFinite(bodyZoom) && bodyZoom > 0) return bodyZoom;
	return 1;
}

// Keep the browser's original Element getter: some skin extensions patch
// HTMLElement.prototype (including canvas) to return logical coordinates.
// The visual rect is the shared player's only coordinate contract.
const originalElementRect = typeof Element !== "undefined" &&
	typeof Element.prototype.getBoundingClientRect === "function" &&
	Function.prototype.toString.call(Element.prototype.getBoundingClientRect).includes("[native code]")
	? Element.prototype.getBoundingClientRect : null;

function getVisualRect(element) {
	if (originalElementRect) return originalElementRect.call(element);
	const rect = element.getBoundingClientRect();
	// Compatibility is a fallback only if the original browser getter is
	// already unavailable (e.g. Element.prototype was patched before loading).
	if (!isDynamicZoomCompatibilityEnabled()) return rect;
	const zoom = getDocumentZoom();
	return { left: rect.left * zoom, top: rect.top * zoom, width: rect.width * zoom, height: rect.height * zoom };
}

function getCanvasLocalRect(rect, canvas) {
	const canvasRect = getVisualRect(canvas);
	return {
		left: rect.left - canvasRect.left,
		top: rect.top - canvasRect.top,
		width: rect.width,
		height: rect.height,
	};
}

function getPlayerLocalOpacity(player) {
	let opacity = 1;
	for (let node = player; node && node !== ui.arena && node !== document.body; node = node.parentElement) {
		const value = parseFloat(window.getComputedStyle(node).opacity);
		if (Number.isFinite(value)) opacity *= value;
	}
	return Math.max(0, Math.min(1, opacity));
}

function isMenuDimmed() {
	return !!(ui.arena?.classList?.contains("paused") || ui.arena?.classList?.contains("menupaused") || document.querySelector(".pausedbg"));
}

class SharedDynamicRenderer {
	constructor() {
		this.pathPrefix = `${window.decadeUIPath || ""}assets/dynamic/`;
		this.playerStates = new WeakMap();
		this.activeStates = new Set();
		this.layoutFrame = null;
		this.upperRenderer = null;
		this.menuDimmed = false;
		this.canvasOpacity = 1;
		this.legacyStates = new Map();
	}

	getDynamicZoomScale() {
		return getDocumentZoom();
	}

	syncDynamicNodeScale(node, zoomScale = this.getDynamicZoomScale()) {
		// 动皮容器尺寸已经来自玩家实际 DOM，game.deviceZoom 已包含在该尺寸中。
		// 再乘 deviceZoom 会在手机端重复缩小，且不同分辨率下误差并不固定。
		if (node?.isSpine) node._baseScale = zoomScale;
	}

	ensureUpperRenderer() {
		if (this.upperRenderer) {
			// 首次使用时 ui.arena 可能还不存在（画布挂在 body 上），或 arena 被重建：补挂到当前 arena
			const canvas = this.upperRenderer.canvas;
			if (ui.arena && canvas && canvas.parentNode !== ui.arena) this.mountUpperCanvas();
			return this.upperRenderer;
		}
		const layer = dynamicCanvasLayers.player;
		let canvas = document.getElementById(layer.canvasId);
		if (!canvas) {
			canvas = document.createElement("canvas");
			canvas.id = layer.canvasId;
			canvas.className = "animation-player";
			(ui.arena || document.body).appendChild(canvas);
		}
		this.upperRenderer = new SpineRenderer(canvas, { dprAdaptive: true, measureRect: getVisualRect });
		// 旧十周年UI中 renderer 本身就是消息端点。兼容能力必须挂在真实
		// renderer 上，不能只依赖 player.dynamic.renderer 外面的一层代理，
		// 否则皮肤切换缓存或重新赋值 renderer 后 postMessage 会消失。
		this.installLegacyRendererBridge(this.upperRenderer);
		this.upperRenderer.canvas.style.zIndex = String(layer.cssZIndex);
		this.mountUpperCanvas();
		window.decadeUI?.bodySensor?.addListener?.(() => {
			this.syncUpperCanvasBounds();
			this.upperRenderer.resized = false;
		}, true);
		return this.upperRenderer;
	}

	installLegacyRendererBridge(renderer) {
		Object.defineProperty(renderer, "postMessage", {
			configurable: false,
			enumerable: false,
			writable: false,
			value: message => this.handleLegacyRendererMessage(message),
		});
	}

	createPreviewRenderer(canvas) {
		return new SpineRenderer(canvas, { dprAdaptive: true, measureRect: getVisualRect });
	}

	mountUpperCanvas() {
		const canvas = this.upperRenderer?.canvas;
		const parent = ui.arena || document.body;
		if (!canvas) return;
		if (canvas.parentNode !== parent) {
			parent.insertBefore(canvas, parent.firstChild);
			canvas._decadeFullscreenBoundsKey = null; // 换了父节点，位置/尺寸必须重新计算
		}
		canvas.style.zIndex = String(dynamicCanvasLayers.player.cssZIndex);
		canvas.style.position = "absolute";
		canvas.style.pointerEvents = "none";
		this.syncUpperCanvasBounds();
		this.upperRenderer.resized = false;
	}

	syncUpperCanvasBounds() {
		const canvas = this.upperRenderer?.canvas;
		const arena = ui.arena;
		if (!canvas || !arena) return;
		if (canvas.parentNode !== arena) {
			// 布局循环每帧都会进来：arena 被重建/替换后，画布不能一直留在旧节点上
			this.mountUpperCanvas();
			return;
		}
		const arenaRect = getVisualRect(arena);
		const arenaWidth = arena.clientWidth || arenaRect.width || 1;
		const arenaHeight = arena.clientHeight || arenaRect.height || 1;
		const scaleX = arenaRect.width / arenaWidth || 1;
		const scaleY = arenaRect.height / arenaHeight || 1;
		const viewportWidth = window.innerWidth || document.documentElement.clientWidth || arenaRect.width;
		const viewportHeight = window.innerHeight || document.documentElement.clientHeight || arenaRect.height;
		const nextBounds = {
			left: -arenaRect.left / scaleX,
			top: -arenaRect.top / scaleY,
			width: viewportWidth / scaleX,
			height: viewportHeight / scaleY,
		};
		const boundsKey = `${nextBounds.left}|${nextBounds.top}|${nextBounds.width}|${nextBounds.height}`;
		if (canvas._decadeFullscreenBoundsKey === boundsKey) return;
		canvas._decadeFullscreenBoundsKey = boundsKey;
		canvas.style.left = `${nextBounds.left}px`;
		canvas.style.top = `${nextBounds.top}px`;
		canvas.style.right = "auto";
		canvas.style.bottom = "auto";
		canvas.style.width = `${nextBounds.width}px`;
		canvas.style.height = `${nextBounds.height}px`;
		this.upperRenderer.resized = false;
	}

	getPlayerState(player) {
		let state = this.playerStates.get(player);
		if (state) return state;
		if (!player.$dynamicWrap) {
			const wrap = document.createElement("div");
			wrap.className = "decade-dynamic-wrap";
			wrap.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;";
			player.$dynamicWrap = wrap;
		}
		const ownsRenderer = !isBattleTarget(player);
		let renderer;
		if (ownsRenderer) {
			const canvas = document.createElement("canvas");
			canvas.className = "animation-player decade-preview-canvas";
			Object.assign(canvas.style, { position: "absolute", left: "0", top: "0", width: "100%", height: "100%", pointerEvents: "none", zIndex: "1" });
			player.$dynamicWrap.appendChild(canvas);
			renderer = this.createPreviewRenderer(canvas);
			this.installLegacyRendererBridge(renderer);
		} else renderer = this.ensureUpperRenderer();
		const playerLayer = dynamicCanvasLayers.player.containers.player;
		const root = renderer.createContainer({
			name: "player",
			fatherDOM: player.$dynamicWrap,
			zIndex: playerLayer,
		});
		const backgroundLayer = renderer.createContainer({
			name: "background",
			fatherDOM: player.$dynamicWrap,
			zIndex: playerLayer,
		});
		const background1 = renderer.createContainer({
			name: "background1",
			fatherDOM: player.$dynamicWrap,
			zIndex: playerLayer,
		});
		const background2 = renderer.createContainer({
			name: "background2",
			fatherDOM: player.$dynamicWrap,
			zIndex: playerLayer,
		});
		const avatarLayer = renderer.createContainer({
			name: "avatar",
			fatherDOM: player.$dynamicWrap,
			zIndex: playerLayer + 0.05,
		});
		const avatar1 = renderer.createContainer({
			name: "avatar1",
			fatherDOM: player.$dynamicWrap,
			zIndex: playerLayer + 0.1,
		});
		const avatar2 = renderer.createContainer({
			name: "avatar2",
			fatherDOM: player.$dynamicWrap,
			zIndex: playerLayer + 0.2,
		});
		root.addChild(backgroundLayer);
		backgroundLayer.addChild(background1);
		backgroundLayer.addChild(background2);
		root.addChild(avatarLayer);
		avatarLayer.addChild(avatar1);
		avatarLayer.addChild(avatar2);
		state = {
			legacyId: legacyDynamicId++,
			ownsWrap: player.$dynamicWrap.parentNode !== player,
			counted: false,
			wasConnected: player.isConnected,
			player,
			renderer,
			ownsRenderer,
			root,
			backgroundLayer,
			background1,
			background2,
			avatarLayer,
			avatar1,
			avatar2,
			records: { primary: null, deputy: null },
			background: null,
			outcropMask: window.decadeUI?.config?.dynamicSkinOutcrop || false,
			rect: { width: 0, height: 0 },
			visibleRect: { width: 0, height: 0, extraTop: 0 },
			domOpacity: 1,
			dynamicZoomScale: this.getDynamicZoomScale(),
		};
		state.api = this.createPlayerApi(state);
		this.legacyStates.set(state.legacyId, state);
		this.playerStates.set(player, state);
		this.activeStates.add(state);
		this.updatePlayerLayout(state, true);
		this.startLayoutLoop();
		return state;
	}

	createPlayerApi(state) {
		const legacyRenderer = state.renderer;
		const api = {
			_decadeSharedDynamic: true,
			id: state.legacyId,
			offscreen: false,
			actualRenderer: state.renderer,
			canvas: state.renderer.canvas,
			primary: null,
			deputy: null,
			play: sprite => this.activeStates.has(state) ? this.play(state.player, sprite, false) : null,
			stop: handle => this.stopHandle(state, handle),
			stopAll: () => this.destroyPlayerState(state),
			update: () => this.updatePlayerLayout(state, true),
			destroy: () => this.destroyPlayerState(state),
		};
		Object.defineProperty(api, "renderer", {
			configurable: false,
			enumerable: true,
			get: () => legacyRenderer,
			// 某些旧扩展会尝试回填 renderer。共享播放器只有一个真实
			// renderer，这里保留稳定门面，不允许外部赋值把消息桥覆盖掉。
			set: () => {},
		});
		Object.defineProperty(api, "outcropMask", {
			get: () => state.outcropMask,
			set: value => {
				state.outcropMask = value || false;
				this.updatePlayerLayout(state, true);
			},
		});
		return api;
	}

	play(player, sprite, isDeputy) {
		if (!canPlayDynamic(player)) return null;
		if (void 0 === sprite) {
			console.error("playDynamic: 参数1不能为空");
			return null;
		}
		let data = cloneSprite(sprite);
		if (!data.name) {
			console.error("playDynamic: 缺少 spine name");
			return null;
		}
		const state = this.getPlayerState(player);
		if (player.doubleAvatar) data = applyDoubleAvatarOffset(data, !!isDeputy);
		data.id = data.id ?? builtId++;
		if (!data.player || "object" != typeof data.player) {
			const legacyPlayer = { ...data };
			delete legacyPlayer.player;
			data.player = legacyPlayer;
		}
		// 调整器只修改当前席位数据，不污染同角色其它实例或原始皮肤表。
		data.player = { ...data.player };
		if (data.beijing) {
			data.beijing = cloneSprite(data.beijing);
			data.player.beijing = data.beijing;
		}
		data.loop = data.loop ?? true;
		const slot = isDeputy ? "deputy" : "primary";
		const previous = state.records[slot];
		if (previous) this.stopRecord(state, previous, true);
		if (player.$dynamicWrap.parentNode !== player) player.appendChild(player.$dynamicWrap);
		player.$dynamicWrap.style.removeProperty("background-image");
		state.outcropMask = window.decadeUI?.config?.dynamicSkinOutcrop || false;
		const record = {
			slot,
			sourceSprite: sprite,
			handle: data,
			nodes: [],
			cancelled: false,
			hidden: isDynamicSlotHidden(player, isDeputy),
			legacyHidden: false,
		};
		data._decadeDynamicRecord = record;
		state.records[slot] = record;
		state.api[slot] = data;
		this.updatePlayerLayout(state, true);
		const { renderer } = state;
		if (data.beijing) {
			const background = isDeputy ? state.background2 : state.background1;
			this.loadLayer(renderer, background, record, data.beijing, state, true);
		}
		this.loadLayer(renderer, isDeputy ? state.avatar2 : state.avatar1, record, data, state).then(ok => {
			// 加载期间可能已换肤或停止。只回滚本次主体，背景失败不应撤下有效主体。
			if (record.cancelled || state.records[slot] !== record) return;
			if (!ok) return this.stopHandle(state, data);
			this.emitLegacyRendererMessage({ id: state.legacyId, type: "loadFinish", sprite: data });
		});
		return data;
	}

	playDynamic(target, sprite, isDeputy, options = {}) {
		if (target instanceof Element) return this.playDynamicTo(target, sprite, { ...options, isDeputy });
		const renderer = this.ensureUpperRenderer();
		const container = renderer.createContainer({ name: "dynamic", zIndex: options.zIndex ?? dynamicCanvasLayers.player.containers.player });
		const bounds = getVisualRect(renderer.canvas);
		const rect = options.rect || { left: 0, top: 0, width: bounds.width || window.innerWidth, height: bounds.height || window.innerHeight };
		container.setPosition(rect.left, rect.top);
		container.setContentSize(rect.width, rect.height);
		const data = cloneSprite(target);
		data.id = data.id ?? builtId++;
		data.loop = data.loop ?? true;
		const record = { slot: "floating", handle: data, nodes: [], cancelled: false };
		const stop = () => {
			if (record.cancelled) return;
			record.cancelled = true;
			renderer.destroyContainer(container);
			record.nodes.length = 0;
		};
		this.loadLayer(renderer, container, record, data).then(ok => {
			if (!ok) stop();
		});
		return { handle: data, container, stop };
	}

	playDynamicTo(target, sprite, options = {}) {
		if (!(target instanceof Element)) return null;
		const isDeputy = !!options.isDeputy;
		const handle = this.play(target, sprite, isDeputy);
		if (!handle) return null;
		const { api } = this.playerStates.get(target);
		return {
			handle,
			stop: () => api.stop(handle),
			destroy: () => {
				if (handle._decadeDynamicRecord) api.destroy();
			},
		};
	}

	// 节点从创建到挂载期间已占用纹理引用。若任何一步失败，必须在这里归还。
	async loadLayer(renderer, container, record, sprite, state, background = false) {
		let node;
		try {
			if (!sprite.name) return false;
			const filename = this.resolveDynamicPath(sprite.name);
			const skelType = (sprite.skelType || (sprite.json ? "json" : "skel")).toLowerCase();
			const loaded = await renderer.loadSpineAssets(filename, skelType, sprite.version);
			if (!loaded || record.cancelled) return false;
			const meta = state ? {
				name: filename,
				action: sprite.action,
				loop: sprite.loop ?? true,
				loopCount: sprite.loopCount,
				speed: sprite.speed ?? 1,
				x: sprite.x,
				y: sprite.y,
				width: sprite.width,
				height: sprite.height,
				scale: sprite.scale,
				angle: sprite.angle,
				rotation: sprite.rotation,
				mirror: sprite.mirror,
				flipX: sprite.flipX ?? sprite.filpX,
				flipY: sprite.flipY ?? sprite.filpY,
				...getDynamicAlphaMeta(sprite),
				hideSlots: sprite.hideSlots,
				clipSlots: sprite.clipSlots,
				disableMask: sprite.disableMask,
				skelType,
				version: sprite.version,
			} : { ...sprite, name: filename, skelType };
			node = await renderer.createSpineNode(filename, meta);
			if (!node || record.cancelled) return false;
			const pendingEdit = record.positionEdits?.[background ? "beijing" : "daiji"];
			if (pendingEdit) {
				Object.assign(meta, pendingEdit);
				Object.assign(node, pendingEdit);
				if (Number.isFinite(pendingEdit.scale)) node.scaleX = node.scaleY = pendingEdit.scale;
			}
			node._origMeta = { x: meta.x ?? [0, 0.5], y: meta.y ?? [0, 0.5], scale: meta.scale };
			node._containerRect = { width: container._contentWidth, height: container._contentHeight };
			if (state) {
				node.flipX = !!meta.flipX || !!meta.mirror;
				node.flipY = !!meta.flipY;
				node.opacity = meta.opacity;
				node.visible = isDynamicLayerVisible(state, record, background);
				node._containerRect = background ? { width: state.visibleRect.width, height: state.visibleRect.height } : { ...state.rect };
				if (background) node._decadeDynamicLayer = "background";
				this.syncDynamicNodeScale(node, state.dynamicZoomScale);
			}
			renderer._setupAnimation(node, meta);
			if (state) this.setupLegacyIdleSequence(node, sprite, background);
			container.addChild(node);
			renderer.start();
			record.nodes.push(node);
			node = null; // 所有权交给 stopRecord 或悬浮容器
			return true;
		} catch (error) {
			if (!record.cancelled) console.warn("[十周年UI] 动皮加载或动作初始化失败", sprite.name, error);
			return false;
		} finally {
			if (node) {
				node.container?.removeChild(node);
				node.destroy();
			}
		}
	}

	async setBackground(state, background) {
		const src = this.resolveDynamicPath(background);
		if (state.background?.src === src) return;
		this.clearBackground(state);
		const node = new ImageNode(src, { x: [0, 0.5], y: [0, 0.5], width: [0, 1], height: [0, 1], fit: "stretch", opacity: 1 });
		state.background = { src, node };
		state.backgroundLayer.addChild(node);
		node._origMeta = { x: [0, 0.5], y: [0, 0.5] };
		node._containerRect = { width: state.visibleRect.width, height: state.visibleRect.height };
		await node.load();
		if (state.background?.node !== node) {
			node.destroy();
			return;
		}
		state.renderer.start();
	}

	findAnimationName(node, names) {
		const animations = node?.skeleton?.data?.animations || [];
		for (const expected of names.filter(Boolean)) {
			const found = animations.find(animation => animation.name.toLowerCase() === String(expected).toLowerCase());
			if (found) return found.name;
		}
		return null;
	}

	setupLegacyIdleSequence(node, sprite, isBackground) {
		if (!node?.state || !node?.skeleton?.data) return;
		const legacyConfig = sprite.player && "object" == typeof sprite.player ? sprite.player : sprite;
		const rawAction = "string" == typeof sprite.action ? sprite.action : "string" == typeof legacyConfig.action ? legacyConfig.action : null;
		// chuchang 不能成为循环待机标签，否则 recoverDaiJi 后会永久循环出场。
		const configuredAction = rawAction && !/^chuchang$/i.test(rawAction) ? rawAction : null;
		const idle = this.findAnimationName(node, [configuredAction, ...(isBackground ? ["DaiJi", "BeiJing", "play", "idle", "animation"] : ["DaiJi", "play", "idle", "animation"])]);
		const embeddedIntro = !isBackground && true !== legacyConfig.shizhounian ? this.findAnimationName(node, [legacyConfig.ss_jinchang, "ChuChang"]) : null;
		if (idle) {
			// 非 shizhounian 动皮可能把出场做成主骨骼 action：只播一次，
			// 然后由 Spine AnimationState 队列切回待机。shizhounian 的
			// chuchang 通常是独立骨骼，交给皮肤切换的出框 Worker 播放。
			if (embeddedIntro && embeddedIntro !== idle) {
				node.state.setAnimation(0, embeddedIntro, false).mixDuration = 0;
				node.state.addAnimation(0, idle, true, 0);
			} else {
				node.state.setAnimation(0, idle, true).mixDuration = 0;
			}
			node.action = idle;
			node.loop = true;
			node._decadeIdleAction = idle;
		}
	}

	clearBackground(state) {
		const node = state.background?.node;
		if (node) {
			const container = node.container;
			container?.removeChild?.(node);
			node.destroy();
		}
		state.background = null;
	}

	stopSlot(state, slot) {
		const record = state.records[slot];
		if (record) this.stopRecord(state, record);
	}

	stopHandle(state, handle) {
		const record = handle?._decadeDynamicRecord;
		if (!record || state.records[record.slot] !== record) return;
		this.stopRecord(state, record);
		if (!state.records.primary && !state.records.deputy) this.destroyPlayerState(state);
	}

	stopRecord(state, record, replacing = false) {
		record.cancelled = true;
		for (const node of record.nodes) {
			const container = node.container;
			container?.removeChild?.(node);
			node.destroy();
		}
		record.nodes.length = 0;
		if (state.records[record.slot] === record) state.records[record.slot] = null;
		if (state.api[record.slot] === record.handle) state.api[record.slot] = null;
		record.handle._decadeDynamicRecord = null;
		if (!replacing && state.player.dynamic === state.api) {
			const { slot } = record;
			state.player.classList.remove(slot === "primary" ? "d-skin" : "d-skin2", `decade-dynamic-${slot}-hidden`);
			state.player.$dynamicWrap?.querySelector(`:scope > .${slot}-bg`)?.style.removeProperty("background-image");
		}
	}

	destroyPlayerState(state) {
		if (!this.activeStates.delete(state)) return;
		this.stopSlot(state, "primary");
		this.stopSlot(state, "deputy");
		this.clearBackground(state);
		state.renderer.destroyContainer(state.avatar1);
		state.renderer.destroyContainer(state.avatar2);
		state.renderer.destroyContainer(state.avatarLayer);
		state.renderer.destroyContainer(state.background1);
		state.renderer.destroyContainer(state.background2);
		state.renderer.destroyContainer(state.backgroundLayer);
		state.renderer.destroyContainer(state.root);
		if (state.ownsRenderer) {
			// 此画布不复用，释放独立 WebGL 上下文。对局共享画布不受影响。
			const canvas = state.renderer.canvas;
			const lose = state.renderer.gl?.getExtension?.("WEBGL_lose_context");
			state.renderer.destroy();
			lose?.loseContext();
			canvas.remove();
		}
		this.legacyStates.delete(state.legacyId);
		const { player } = state;
		this.playerStates.delete(player);
		player.classList.remove("decade-dynamic-primary-hidden", "decade-dynamic-deputy-hidden");
		if (state.ownsWrap || player.dynamic === state.api) player.$dynamicWrap?.remove();
		if (player.dynamic === state.api) player.dynamic = null;
		if (state.counted && window.decadeUI) decadeUI.CUR_DYNAMIC = Math.max(0, decadeUI.CUR_DYNAMIC - 1);
		if (!this.activeStates.size && this.layoutFrame != null) {
			globalThis.cancelAnimationFrame?.(this.layoutFrame);
			this.layoutFrame = null;
		}
	}

	getLegacyRecord(state, skinId, isPrimary) {
		const records = Object.values(state?.records || {}).filter(Boolean);
		if (skinId != null) return records.find(record => record.handle?.id === skinId) || null;
		if (typeof isPrimary === "boolean") return state?.records?.[isPrimary ? "primary" : "deputy"] || null;
		return records[0] || null;
	}

	emitLegacyRendererMessage(data, isCurrent = () => true) {
		const renderer = this.legacyStates.get(data.id)?.renderer ?? this.upperRenderer;
		// Worker replies arrive asynchronously: 千幻先发送 POSITION，再注册 listener。
		queueMicrotask(() => {
			if (isCurrent() && this.legacyStates.get(data.id)?.renderer === renderer && typeof renderer?.onmessage === "function") renderer.onmessage({ data });
		});
	}

	handleLegacyRendererMessage(message) {
		if (!message || "object" != typeof message) return;
		const messageId = message.id ?? message.data?.id;
		const state = this.legacyStates.get(messageId);
		if (!state && "StartPlay" !== message.message) return;
		const skinId = message.skinID ?? message.skinId;
		const record = this.getLegacyRecord(state, skinId, message.isPrimary);
		// 旧消息可能在原位换肤后才到达，不能把它转交给当前皮肤。
		if (!record && (skinId != null || !["StartPlay", "UPDATE", "hideAllNode"].includes(message.message))) return false;
		const nodes = record?.nodes || [];
		// 出框消息和国战暗将各自控制可见性，任何一方都不能覆盖另一方或皮肤自己的透明度。
		const setVisible = (visible, target = record) => {
			if (!target) return;
			target.legacyHidden = !visible;
			for (const node of target.nodes) node.visible = isDynamicLayerVisible(state, target, node._decadeDynamicLayer === "background");
			state.renderer.start();
		};
		switch (message.message) {
			case "StartPlay":
				if (state) this.emitLegacyRendererMessage({ id: state.legacyId, type: "playSkinEnd" });
				return !!state;
			case "ACTION": {
				const action = message.action === "Qhly" ? "GongJi" : message.action;
				let played = false;
				for (const node of nodes) {
					const nextAction = this.findAnimationName(node, [action]);
					if (!nextAction) continue;
					if (!played) setVisible(true);
					const idle = node._decadeIdleAction;
					if (nextAction === idle) {
						node.state.setAnimation(0, nextAction, true).mixDuration = 0;
					} else {
						node.state.setAnimation(0, nextAction, false).mixDuration = 0;
						if (idle) node.state.addAnimation(0, idle, true, 0);
					}
					played = true;
				}
				state.renderer.start();
				return played;
			}
			case "SHOW":
				setVisible(true);
				return true;
			case "HIDE":
			case "HIDE2":
				setVisible(false);
				return true;
			case "hideAllNode":
				for (const slot of Object.values(state.records)) setVisible(false, slot);
				this.emitLegacyRendererMessage({ id: state.legacyId, type: "hideAllNodeEnd" });
				return true;
			case "recoverDaiJi":
				setVisible(true);
				for (const node of nodes) {
					const idle = node._decadeIdleAction || this.findAnimationName(node, ["DaiJi", "play", "idle", "animation"]);
					if (idle) node.state.setAnimation(0, idle, true).mixDuration = 0;
				}
				state?.renderer?.start?.();
				return true;
			case "POSITION": {
				const target = getEditableLayer(record, message.mode ?? (message.dybg === true ? "beijing" : undefined));
				if (!target) return false;
				this.emitLegacyRendererMessage({ id: state.legacyId, type: "position", ...getEditablePosition(target) }, () => state.records[record.slot] === record && !record.cancelled);
				return true;
			}
			case "RESIZE":
			case "ADJUST":
				{
					const target = getEditableLayer(record, message.mode ?? (message.dybg === true ? "beijing" : undefined));
					// 出框等动作由千幻自己的 Worker 调整，不把其坐标套给待机/背景。
					if (!target) return false;
					const { config, player, node, background } = target;
					const edit = {};
					for (const axis of ["x", "y"]) if (message[axis] != null) edit[axis] = editablePosition(message[axis]);
					if (Number.isFinite(message.scale) && message.scale > 0) edit.scale = message.scale;
					if (Number.isFinite(message.angle)) edit.angle = message.angle;
					Object.assign(config, edit);
					if (!background) Object.assign(player, edit);
					const pending = (record.positionEdits ||= {});
					Object.assign(pending[background ? "beijing" : "daiji"] ||= {}, edit);
					if (node) {
						Object.assign(node._origMeta ||= {}, edit);
						Object.assign(node, edit);
						if (Number.isFinite(edit.scale)) node.scaleX = node.scaleY = edit.scale;
					}
					state.renderer.start();
					return true;
				}
			case "changeSkelSkin":
				for (const node of nodes) {
					try {
						node.skeleton?.setSkinByName?.(message.skinName);
						node.skeleton?.setSlotsToSetupPose?.();
					} catch (error) {
						console.warn(`[十周年UI] 旧动皮接口切换 Skeleton skin 失败：${message.skinName}`, error);
					}
				}
				state.renderer.start();
				return true;
			case "CHANGE_ACTION": {
				const skinInfo = message.skinInfo || {};
				if (record?.handle?.player && "object" == typeof skinInfo) Object.assign(record.handle.player, skinInfo);
				for (const node of nodes) {
					if (message.isDefault) {
						const idle = node._decadeIdleAction || this.findAnimationName(node, ["DaiJi", "play", "idle", "animation"]);
						if (idle) node.state.setAnimation(0, idle, true).mixDuration = 0;
					}
					else {
						const action = this.findAnimationName(node, [skinInfo.action]);
						if (action) node.setAction(action, 0);
					}
				}
				state.renderer.start();
				return true;
			}
			case "UPDATE":
				this.updatePlayerLayout(state, true);
				return true;
			default:
				return false;
		}
	}

	updatePlayerLayout(state, force) {
		if (!this.activeStates.has(state)) return;
		const { player, root, backgroundLayer, background1, background2, avatarLayer, avatar1, avatar2 } = state;
		this.updateHiddenSlots(state);
		this.updateDomOpacity(state);
		let anchor = player.$dynamicWrap;
		if (!anchor || !player.isConnected) {
			if (root.visible !== false) root.setVisible(false);
			return;
		}
		state.wasConnected = true;
		let rect = getVisualRect(anchor);
		if (!rect.width && !rect.height) rect = getVisualRect(player);
		const visible = !!(rect.width && rect.height && player.offsetParent !== null);
		// 无可见节点超过 30 帧后渲染器会休眠，布局循环负责在重新显示时唤醒。
		if (visible && !root.visible) state.renderer.start();
		if (root.visible !== visible) root.setVisible(visible);
		if (!visible) return;
		syncMobileCap(state, rect);
		const dynamicZoomScale = this.getDynamicZoomScale();
		const outcrop = getDynamicOutcropConfig(state.outcropMask);
		// 对局取旧版独立 canvas 的逻辑高度，再映射到实际视觉缩放。
		// 手杀已有 108% 的 wrap 高度，不能再重复追加静皮露头的 27px。
		const extraTop = outcrop ? (!state.ownsRenderer && anchor.clientHeight > 0
			? Math.max(0, Math.round(outcrop.canvasHeight * rect.height / anchor.clientHeight - rect.height))
			: Math.round(rect.height * outcrop.extraTopRatio)) : 0;
		if (state.ownsRenderer) {
			const canvas = state.renderer.canvas;
			const ratio = extraTop / rect.height * 100;
			const top = `${-ratio}%`, height = `${100 + ratio}%`;
			if (canvas.style.top !== top || canvas.style.height !== height) {
				canvas.style.top = top;
				canvas.style.height = height;
				state.renderer.resized = false;
			}
		}
		const localRect = getCanvasLocalRect(rect, state.renderer.canvas);
		const width = localRect.width;
		const height = localRect.height + extraTop;
		const left = localRect.left;
		const top = localRect.top - extraTop;
		if (force || state.rect.width !== width || state.rect.height !== height || state.rect.left !== left || state.rect.top !== top || state.visibleRect.extraTop !== extraTop || state.dynamicZoomScale !== dynamicZoomScale) {
			state.rect = { left, top, width, height };
			state.visibleRect = { width, height: localRect.height, extraTop };
			state.dynamicZoomScale = dynamicZoomScale;
			root.setPosition(left, top);
			root.setContentSize(width, height);
			root.setMask(null);
			const uiStyle = getCurrentUiStyle();
			const lutouEnabled = !!outcrop;
			const baseMask = SpineMask.fromLegacyDrawMask([0, 0, width, localRect.height], "bg", lutouEnabled, uiStyle);
			backgroundLayer.setPosition(0, extraTop);
			backgroundLayer.setContentSize(width, localRect.height);
			backgroundLayer.setMask(baseMask);
			background1.setPosition(0, 0);
			background2.setPosition(0, 0);
			background1.setContentSize(width, localRect.height);
			background2.setContentSize(width, localRect.height);
			avatarLayer.setPosition(0, 0);
			avatarLayer.setContentSize(width, height);
			// 人物 canvas 的圆弧应从自身顶端开始，不能再裁掉额外露头空间。
			const avatarMaskLocation = lutouEnabled && uiStyle === "off" && !state.ownsRenderer
				? [0, extraTop, width, localRect.height] : [0, 0, width, height];
			avatarLayer.setMask(SpineMask.fromLegacyDrawMask(avatarMaskLocation, "pe", lutouEnabled, uiStyle));
			avatar1.setPosition(0, 0);
			avatar2.setPosition(0, 0);
			if (player.doubleAvatar) {
				background1.setMask(SpineMask.rect(0, 0, width / 2, localRect.height));
				background2.setMask(SpineMask.rect(width / 2, 0, width / 2, localRect.height));
				avatar1.setMask(SpineMask.rect(0, 0, width / 2, height));
				avatar2.setMask(SpineMask.rect(width / 2, 0, width / 2, height));
			} else {
				background1.setMask(null);
				background2.setMask(null);
				avatar1.setMask(null);
				avatar2.setMask(null);
			}
			this.updateNodeRects(state);
		}
	}

	updateNodeRects(state) {
		const rect = { width: state.rect.width, height: state.rect.height };
		const backgroundRect = { width: state.visibleRect.width, height: state.visibleRect.height };
		const zoomScale = state.dynamicZoomScale || this.getDynamicZoomScale();
		for (const record of Object.values(state.records)) {
			if (!record) continue;
			for (const node of record.nodes) {
				node._containerRect = node._decadeDynamicLayer === "background" ? backgroundRect : rect;
				this.syncDynamicNodeScale(node, zoomScale);
			}
		}
		if (state.background?.node) state.background.node._containerRect = backgroundRect;
	}

	updateDomOpacity(state) {
		// 局部画布由 DOM 自然继承透明度，不重复乘一次。
		if (state.ownsRenderer) return;
		const opacity = getPlayerLocalOpacity(state.player);
		const changed = Math.abs(opacity - state.domOpacity) >= 0.01;
		if (changed) state.domOpacity = opacity;
		if (this._batchOpacity) {
			if (changed) this._batchOpacity.add(state);
			return;
		}
		this.updateCanvasOpacityState();
		if (changed) this.syncStateOpacity(state);
	}

	updateCanvasOpacityState() {
		const renderer = this.upperRenderer;
		if (!renderer?.canvas) return;
		const dimmed = isMenuDimmed();
		const states = [...this.activeStates].filter(state => !state.ownsRenderer && state.player?.isConnected && state.root.visible !== false);
		let nextOpacity = dimmed ? 0.5 : 1;
		const opacities = states.map(state => state.domOpacity).filter(value => Number.isFinite(value));
		if (opacities.length > 1) {
			const minOpacity = Math.min(...opacities);
			const maxOpacity = Math.max(...opacities);
			if (maxOpacity < 0.99 && maxOpacity - minOpacity < 0.05) nextOpacity = Math.min(nextOpacity, minOpacity);
		}
		if (Math.abs(nextOpacity - this.canvasOpacity) < 0.01 && dimmed === this.menuDimmed) return;
		this.menuDimmed = dimmed;
		this.canvasOpacity = nextOpacity;
		renderer.canvas.style.opacity = nextOpacity < 0.99 ? String(nextOpacity) : "";
		renderer.canvas.style.transition = nextOpacity < 0.99 ? "opacity 0.12s linear" : "";
		for (const state of states) this.syncStateOpacity(state);
		renderer.start();
	}

	syncStateOpacity(state) {
		const canvasOpacity = this.canvasOpacity || 1;
		const nextAlpha = Math.max(0, Math.min(1, canvasOpacity < 0.99 ? state.domOpacity / canvasOpacity : state.domOpacity));
		if (Math.abs(nextAlpha - state.root.alpha) < 0.01) return;
		state.root.alpha = nextAlpha;
		state.root.updateTransform();
		state.renderer.start();
	}

	updateHiddenSlots(state) {
		const primaryHidden = !!state.records.primary && isDynamicSlotHidden(state.player, false);
		const deputyHidden = !!state.records.deputy && isDynamicSlotHidden(state.player, true);
		state.player?.classList?.toggle("decade-dynamic-primary-hidden", primaryHidden);
		state.player?.classList?.toggle("decade-dynamic-deputy-hidden", deputyHidden);
		if (state.background1.visible !== !primaryHidden) state.background1.setVisible(!primaryHidden);
		if (state.background2.visible !== !deputyHidden) state.background2.setVisible(!deputyHidden);
		if (state.avatar1.visible !== !primaryHidden) state.avatar1.setVisible(!primaryHidden);
		if (state.avatar2.visible !== !deputyHidden) state.avatar2.setVisible(!deputyHidden);
		for (const slot of ["primary", "deputy"]) {
			const record = state.records[slot];
			if (!record) continue;
			const hidden = slot === "deputy" ? deputyHidden : primaryHidden;
			if (record.hidden === hidden) continue;
			record.hidden = hidden;
			for (const node of record.nodes) node.visible = isDynamicLayerVisible(state, record, node._decadeDynamicLayer === "background");
			state.renderer.start();
		}
	}

	startLayoutLoop() {
		if (this.layoutFrame != null) return;
		const step = () => {
			this.layoutFrame = null;
			if (!this.activeStates.size) return;
			this.syncUpperCanvasBounds();
			this._batchOpacity = new Set();
			for (const state of this.activeStates) {
				// 单个玩家出错不能影响其他玩家，也不能让整个布局循环停掉。
				try {
					// 预览和新角色可能先播放再挂载，只有曾经挂载的目标才会被回收。
					if (state.wasConnected && !state.player.isConnected) this.destroyPlayerState(state);
					else this.updatePlayerLayout(state);
				} catch (e) {
					console.error("[SharedDynamicPlayer] 布局更新失败:", e);
				}
			}
			const changed = this._batchOpacity;
			this._batchOpacity = null;
			this.updateCanvasOpacityState();
			for (const state of changed) if (this.activeStates.has(state)) this.syncStateOpacity(state);
			if (this.activeStates.size) this.layoutFrame = requestAnimationFrame(tick);
		};
		// 外层兜底：任何异常都不能让 rAF 循环永久中断（否则所有动皮的位置和透明度同步都会停止）。
		const tick = () => {
			try {
				step();
			} catch (e) {
				console.error("[SharedDynamicPlayer] 布局循环异常:", e);
				this._batchOpacity = null;
				this.layoutFrame = null;
				if (this.activeStates.size) this.layoutFrame = requestAnimationFrame(tick);
			}
		};
		this.layoutFrame = requestAnimationFrame(tick);
	}

	refreshZoomCompatibility() {
		this.syncUpperCanvasBounds();
		for (const state of this.activeStates) {
			this.updatePlayerLayout(state, true);
			if (state.ownsRenderer) state.renderer.start();
		}
		this.upperRenderer?.start?.();
	}

	resolveDynamicPath(path) {
		if (!path) return path;
		if (isExternalPath(path) || path.startsWith(this.pathPrefix)) return path;
		return `${this.pathPrefix}${path}`;
	}
}

function refreshSharedDynamicZoomCompatibility() {
	sharedDynamicRenderer?.refreshZoomCompatibility();
}

export { SharedDynamicRenderer, getSharedDynamicRenderer, refreshSharedDynamicZoomCompatibility, getVisualRect };
