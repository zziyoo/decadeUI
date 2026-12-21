import { lib, game } from "noname";
import { dynamicCanvasLayers } from "./containerConfig.js";

let loadPromise = null;
let loadedCore = null;
let ownedContext = null;
let sharedPlayer = null;
let skHandleId = 0;

function extensionBasePath() {
	return window.decadeUIPath || `${lib.assetURL || ""}extension/十周年UI/`;
}

// Only the single flight below may inject these scripts. A failed load must
// not leave a dead script node that a later attempt waits on indefinitely.
function loadScript(url) {
	return new Promise((resolve, reject) => {
		const script = document.createElement("script");
		script.src = url;
		script.onload = () => resolve();
		script.onerror = () => {
			script.remove();
			reject(new Error(`无法加载 Laya 脚本：${url}`));
		};
		document.head.appendChild(script);
	});
}

function ensureSkSuffix(path) {
	if (!path || /\.[a-z0-9]+(?:[?#].*)?$/i.test(path)) return path;
	return `${path}.sk`;
}

function resolveSkPath(path) {
	if (/^(?:https?:|file:|data:|blob:|\/)/i.test(path)) return path;
	if (path.startsWith(extensionBasePath())) return path;
	if (path.startsWith("extension/")) return `${lib.assetURL || ""}${ensureSkSuffix(path)}`;
	return `${extensionBasePath()}${ensureSkSuffix(path)}`;
}

function getDocumentZoom() {
	const gameZoom = game?.documentZoom;
	if (Number.isFinite(gameZoom) && gameZoom > 0) return gameZoom;
	const windowZoom = window.documentZoom;
	if (Number.isFinite(windowZoom) && windowZoom > 0) return windowZoom;
	const bodyZoom = parseFloat(window.getComputedStyle(document.body).zoom);
	return Number.isFinite(bodyZoom) && bodyZoom > 0 ? bodyZoom : 1;
}

function getCanvasPixelScale(canvas) {
	const rect = canvas?.getBoundingClientRect?.();
	if (!canvas || !rect?.width || !rect?.height) return { x: 1, y: 1, value: 1 };
	const width = Number(canvas.getAttribute("width")) || canvas.width || rect.width;
	const height = Number(canvas.getAttribute("height")) || canvas.height || rect.height;
	const x = width / rect.width || 1;
	const y = height / rect.height || 1;
	return { x, y, value: Math.min(x, y) || 1 };
}

function conflict() {
	return new Error("Laya 全局环境或画布已被占用，已停用本次 SK 播放");
}

function hasConflictingCanvas() {
	return document.getElementById("layaCanvas") || document.getElementById(dynamicCanvasLayers.upper.layaCanvasId);
}

function ownsCurrentStage() {
	return ownedContext && window.Laya === ownedContext.runtime && ownedContext.runtime.stage === ownedContext.stage;
}

async function createContext() {
	const base = extensionBasePath();
	if (!loadedCore) {
		// The vendored core overwrites both globals on evaluation. Never load
		// it on top of another extension, even if that extension has no stage yet.
		if (window.Laya != null || window.Config != null || hasConflictingCanvas()) throw conflict();
		await loadScript(`${base}src/libs/laya.core.min.js`);
		if (!window.Laya?.init || !window.Laya.Config || window.Laya.Config !== window.Config) throw conflict();
		loadedCore = window.Laya;
	}
	function assertAvailable() {
		if (window.Laya !== loadedCore || window.Config !== loadedCore.Config || loadedCore.stage || hasConflictingCanvas()) throw conflict();
	}
	assertAvailable();
	if (!loadedCore.Templet) await loadScript(`${base}src/libs/laya.ani.min.js`);
	assertAvailable();
	if (!loadedCore.Templet) throw new Error("Laya runtime loaded but Templet is unavailable");
	const { Browser, Config, WebGL } = loadedCore;
	Config.isAlpha = true;
	Config.isAntialias = true;
	loadedCore.init(Browser.clientWidth, Browser.clientHeight, WebGL);
	const stage = loadedCore.stage;
	const canvas = loadedCore.Render?.canvas;
	if (!stage || !canvas) throw new Error("Laya 初始化未生成独立的舞台和画布");
	canvas.id = dynamicCanvasLayers.upper.layaCanvasId;
	canvas.classList.add("decade-laya-sk-canvas");
	canvas.style.zIndex = String(dynamicCanvasLayers.upper.layaCssZIndex);
	canvas.style.pointerEvents = "none";
	stage.scaleMode = "exactfit";
	stage.bgColor = null;
	ownedContext = { runtime: loadedCore, stage, canvas };
	return ownedContext;
}

function ensureContext() {
	if (ownedContext && !ownsCurrentStage()) return Promise.reject(conflict());
	if (!loadPromise) loadPromise = createContext().catch(error => {
		loadPromise = null;
		throw error;
	});
	return loadPromise;
}

class LayaSkInstance {
	constructor(player, path, options = {}) {
		this.player = player;
		this.runtime = player.runtime;
		this.stage = player.stage;
		this.id = skHandleId++;
		this.path = resolveSkPath(path);
		this.options = options;
		this.loop = !!options.loop;
		this.keepOnly = this.loop ? false : !!options.keepOnly;
		this.initPlay = options.initPlay !== false;
		this.followed = !!options.followed;
		this.beginIndex = typeof options.beginIndex === "number" ? options.beginIndex : 0;
		this.currentIndex = this.beginIndex - 1;
		this.endIndex = typeof options.endIndex === "number" ? options.endIndex : null;
		this.scale = options.scale ?? 1;
		this.scaleWithElement = !!options.scaleWithElement;
		this.baseReferenceRect = null;
		this.speed = options.speed ?? 1;
		this.alpha = options.alpha ?? options.opacity ?? 1;
		this.offset = options.offset || { x: 0, y: 0 };
		this.fixedPos = Array.isArray(options.pos) ? options.pos : null;
		this.referenceElement = options.pos instanceof HTMLElement ? options.pos : typeof options.pos === "string" ? document.querySelector(options.pos) : null;
		this.onReady = options.onReady;
		this.onPlay = options.onPlay;
		this.onEnd = options.onEnd;
		this.onError = options.onError;
		this.completed = false;
		this.destroyed = false;
		this.armature = null;
		this.templet = options.templet || new this.runtime.Templet();
		this.ready = new Promise(resolve => (this._resolveReady = resolve));
		this._bindEvents();
		if (options.pause) game.pause2?.();
		this.templet.loadAni(this.path);
	}

	_bindEvents() {
		const { Event } = this.runtime;
		this.templet.on(Event.COMPLETE, this, this._onLoadComplete);
		this.templet.on(Event.ERROR, this, this._onLoadError);
	}

	_offEvents() {
		const { Event } = this.runtime;
		this.templet?.off(Event.COMPLETE, this, this._onLoadComplete);
		this.templet?.off(Event.ERROR, this, this._onLoadError);
		this._offStopped();
	}

	_offStopped() {
		const { Event } = this.runtime;
		this.armature?.off(Event.STOPPED, this, this._onStopped);
		this.armature?.off(Event.STOPPED, this, this.end);
	}

	/** 调用外部回调；回调抛错只记录，不能打断实例清理、ready 完成和对局恢复。 */
	_safeCall(name, ...args) {
		try {
			return this[name]?.(...args);
		} catch (error) {
			console.error(`[LayaSkPlayer] ${name} 回调抛出异常:`, error);
		}
	}

	/** 解除 options.pause 带来的对局暂停，且只解除一次。 */
	_releasePause() {
		if (!this.options.pause || this._pauseReleased) return;
		this._pauseReleased = true;
		game.resume2?.();
	}

	_onLoadError(error) {
		console.error("[LayaSkPlayer] loadAni failed:", this.path, error);
		try {
			this._safeCall("onError", error);
		} finally {
			try {
				this.end();
			} finally {
				this._resolveReady?.(null);
			}
		}
	}

	_onLoadComplete() {
		if (this.destroyed || !this.templet) return;
		try {
			this.armature = this.templet.buildArmature(1);
		} catch (error) {
			try {
				this.armature = this.templet.buildArmature(0);
			} catch (innerError) {
				console.error("[LayaSkPlayer] buildArmature failed:", this.path, innerError || error);
				try {
					this._safeCall("onError", innerError || error);
				} finally {
					try {
						this.end();
					} finally {
						this._resolveReady?.(null);
					}
				}
				return;
			}
		}
		this.setScale(this.scale);
		this.setSpeed(this.speed);
		this.setAlpha(this.alpha);
		this.updatePosition();
		this._safeCall("onReady", this.armature, this);
		this._resolveReady?.(this);
		if (this.initPlay) this.play(this.options.action, this.loop);
		if (this.followed) this.startPositionUpdate();
		this.stage.addChild(this.armature);
	}

	getActions() {
		const armature = this.armature;
		if (!armature) return [];
		const count = armature.getAnimNum?.() || this.templet?.getAnimNum?.() || 0;
		const names = [];
		for (let i = 0; i < count; i++) {
			const name = armature.getAniNameByIndex?.(i) || this.templet?.getAniNameByIndex?.(i);
			names.push(name || String(i));
		}
		return names;
	}

	play(action = this.options.action, loop = this.loop) {
		if (!this.armature) return this;
		this.loop = !!loop;
		if (action !== undefined && action !== null && action !== "") {
			this._offStopped();
			const resolvedAction = typeof action === "string" && /^\d+$/.test(action) ? Number(action) : action;
			this._safeCall("onPlay", this.armature, this);
			this.armature.play(resolvedAction, this.loop);
			// 指定动作不参与序列轮播。keepOnly 保留结束帧，直到调用者切换或清除。
			if (!this.loop && !this.keepOnly) this.armature.once(this.runtime.Event.STOPPED, this, this.end);
			return this;
		}
		this.playNext();
		return this;
	}

	playNext() {
		if (!this.armature) return this;
		this._offStopped();
		this.currentIndex++;
		const aniNum = this.endIndex ?? this.armature.getAnimNum?.() ?? 0;
		if (this.currentIndex >= aniNum) {
			if (!this.loop) return this.end();
			this.currentIndex = this.beginIndex;
		}
		this._safeCall("onPlay", this.armature, this);
		this.armature.play(this.currentIndex, false);
		this.armature.once(this.runtime.Event.STOPPED, this, this._onStopped, [aniNum]);
		return this;
	}

	_onStopped(aniNum) {
		if (this.destroyed) return;
		const total = aniNum ?? this.armature?.getAnimNum?.() ?? 0;
		if (!this.loop && !this.keepOnly && this.currentIndex + 1 >= total) {
			this.end();
		} else if (this.currentIndex + 1 < total) {
			this.playNext();
		} else if (!this.keepOnly) {
			this.currentIndex = this.beginIndex - 1;
			this.playNext();
		}
	}

	startPositionUpdate() {
		if (!this.referenceElement || !this.armature || this.positionLoop) return;
		this.positionLoop = true;
		this.runtime.timer.frameLoop(1, this, this.updatePosition);
	}

	stopPositionUpdate() {
		if (!this.positionLoop) return;
		this.runtime.timer.clear(this, this.updatePosition);
		this.positionLoop = false;
	}

	setTargetElement(element) {
		this.referenceElement = element instanceof HTMLElement ? element : typeof element === "string" ? document.querySelector(element) : null;
		this.baseReferenceRect = null;
		this.updatePosition();
		if (this.followed) this.startPositionUpdate();
		return this;
	}

	setScale(scale) {
		this.scale = scale;
		this.applyScale();
		return this;
	}

	getElementScaleRatio() {
		if (!this.scaleWithElement || !this.referenceElement) return 1;
		const rect = this.referenceElement.getBoundingClientRect();
		if (!rect.width || !rect.height) return 1;
		if (!this.baseReferenceRect) this.baseReferenceRect = { width: rect.width, height: rect.height };
		const sx = rect.width / (this.baseReferenceRect.width || rect.width);
		const sy = rect.height / (this.baseReferenceRect.height || rect.height);
		return Math.min(sx || 1, sy || 1);
	}

	applyScale() {
		if (!this.armature) return;
		const canvasScale = getCanvasPixelScale(this.player.canvas).value;
		const ratio = this.getElementScaleRatio();
		if (Array.isArray(this.scale)) this.armature.scale((this.scale[0] ?? 1) * canvasScale * ratio, (this.scale[1] ?? 1) * canvasScale * ratio);
		else this.armature.scale((this.scale ?? 1) * canvasScale * ratio, (this.scale ?? 1) * canvasScale * ratio);
	}

	setSpeed(speed = 1) {
		this.speed = speed;
		this.armature?.playbackRate?.(speed);
		return this;
	}

	setAlpha(alpha = 1) {
		this.alpha = alpha;
		if (this.armature) this.armature.alpha = alpha;
		return this;
	}

	setPosition(x, y) {
		this.fixedPos = [x, y];
		this.updatePosition();
		return this;
	}

	updatePosition() {
		if (!this.armature) return;
		this.applyScale();
		const canvas = this.player.canvas;
		const canvasRect = canvas?.getBoundingClientRect?.() || { left: 0, top: 0, width: 1, height: 1 };
		const canvasScale = getCanvasPixelScale(canvas);
		if (this.fixedPos) {
			this.armature.visible = true;
			this.armature.pos(this.fixedPos[0] * canvasScale.x, this.fixedPos[1] * canvasScale.y);
			return;
		}
		if (!this.referenceElement) return;
		if (!this.referenceElement.isConnected) {
			this.armature.visible = false;
			return;
		}
		this.armature.visible = true;
		const elemRect = this.referenceElement.getBoundingClientRect();
		const centerX = elemRect.left + elemRect.width / 2;
		const centerY = elemRect.top + elemRect.height / 2;
		this.armature.pos((centerX - canvasRect.left) * canvasScale.x + (this.offset.x || 0) * canvasScale.x, (centerY - canvasRect.top) * canvasScale.y + (this.offset.y || 0) * canvasScale.y);
	}

	end() {
		if (this.completed) return this;
		this.completed = true;
		try {
			this.destroy();
			this._safeCall("onEnd");
		} finally {
			// 无论清理或 onEnd 是否出错，都必须解除暂停，否则对局会永久停住
			this._releasePause();
		}
		return this;
	}

	destroy() {
		if (this.destroyed) return this;
		this.destroyed = true;
		// 未经 end() 直接销毁时也要解除暂停（end() 自己会在 onEnd 之后解除）
		if (!this.completed) this._releasePause();
		this._resolveReady?.(null);
		this.stopPositionUpdate();
		this._offEvents();
		try {
			this.armature?.stop?.();
			this.armature?.removeSelf?.();
			this.armature?.removeChildren?.();
			this.armature?.destroy?.(true);
		} catch (error) {
			console.warn("[LayaSkPlayer] armature destroy failed:", error);
		}
		try {
			this.templet?.destroy?.();
		} catch (error) {
			console.warn("[LayaSkPlayer] templet destroy failed:", error);
		}
		this.armature = null;
		this.templet = null;
		this.player.records.delete(this.id);
		return this;
	}
}

class LayaSkPlayer {
	constructor() {
		this.ready = null;
		this.canvas = null;
		this.records = new Map();
		this._resizeHandler = () => this.resize();
	}

	async init() {
		if (this.ready && this.stage && !ownsCurrentStage()) throw conflict();
		if (!this.ready) this.ready = ensureContext().then(({ runtime, stage, canvas }) => {
			this.runtime = runtime;
			this.stage = stage;
			this.canvas = canvas;
			this.resize();
			if (!this._resizeBound) {
				window.addEventListener("resize", this._resizeHandler);
				lib.onresize?.push?.(this._resizeHandler);
				this._resizeBound = true;
			}
			return this;
		}).catch(error => {
			this.ready = null;
			throw error;
		});
		return this.ready;
	}

	resize() {
		if (!this.stage || !ownsCurrentStage()) return;
		const { Browser } = this.runtime;
		this.stage.size(Browser.clientWidth, Browser.clientHeight);
		const canvas = this.canvas;
		canvas.setAttribute("width", String(Browser.clientWidth));
		canvas.setAttribute("height", String(Browser.clientHeight));
		const zoom = getDocumentZoom();
		canvas.style.transformOrigin = "left top";
		canvas.style.transform = zoom && zoom !== 1 ? `matrix(${1 / zoom}, 0, 0, ${1 / zoom}, 0, 0)` : "";
		for (const record of this.records.values()) record.updatePosition();
	}

	async playSkel(path, options = {}) {
		await this.init();
		const instance = new LayaSkInstance(this, path, options);
		this.records.set(instance.id, instance);
		return instance;
	}

	clearSkel(instance) {
		Promise.resolve(instance).then(handle => handle?.end?.());
	}

	clearAll() {
		for (const record of [...this.records.values()]) record.end();
	}
}

function getLayaSkPlayer() {
	if (!sharedPlayer) sharedPlayer = new LayaSkPlayer();
	return sharedPlayer;
}

async function playSkel(path, options) {
	return getLayaSkPlayer().playSkel(path, options);
}

export { LayaSkPlayer, LayaSkInstance, getLayaSkPlayer, playSkel, resolveSkPath };
